// Package store keeps the state of the Zentrale in SQLite: settings, instances (JSON
// documents), users and sessions, the event log, the last status and summary of every
// instance, a state history and a mirror of the alerts of all instances.
package store

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"time"

	"modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"

	"pk95zentrale/internal/model"
)

const dsnOptions = "_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)" +
	"&_pragma=synchronous(NORMAL)&_txlock=immediate"

var migrations = []string{
	`
CREATE TABLE settings (
	key   TEXT PRIMARY KEY,
	value TEXT NOT NULL
);
CREATE TABLE objects (
	kind       TEXT    NOT NULL,
	id         TEXT    NOT NULL,
	data       TEXT    NOT NULL,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	PRIMARY KEY (kind, id)
);
CREATE TABLE users (
	id            INTEGER PRIMARY KEY AUTOINCREMENT,
	username      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
	password_hash TEXT    NOT NULL,
	created_at    INTEGER NOT NULL
);
CREATE TABLE sessions (
	token_hash TEXT    PRIMARY KEY,
	user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	created_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL
);
CREATE TABLE events (
	id          INTEGER PRIMARY KEY AUTOINCREMENT,
	ts          INTEGER NOT NULL,
	severity    TEXT    NOT NULL,
	source      TEXT    NOT NULL,
	title       TEXT    NOT NULL,
	body        TEXT    NOT NULL DEFAULT '',
	instance_id TEXT    NOT NULL DEFAULT ''
);
CREATE INDEX events_ts ON events (ts);
CREATE INDEX events_instance ON events (instance_id, id);
CREATE TABLE statuses (
	instance_id TEXT PRIMARY KEY,
	data        TEXT NOT NULL
);
CREATE TABLE history (
	instance_id TEXT    NOT NULL,
	ts          INTEGER NOT NULL,
	state       TEXT    NOT NULL,
	PRIMARY KEY (instance_id, ts)
) WITHOUT ROWID;
CREATE TABLE alerts (
	id          INTEGER PRIMARY KEY AUTOINCREMENT,
	instance_id TEXT    NOT NULL,
	remote_id   INTEGER NOT NULL,
	device_id   TEXT    NOT NULL DEFAULT '',
	device_name TEXT    NOT NULL DEFAULT '',
	check_key   TEXT    NOT NULL DEFAULT '',
	check_name  TEXT    NOT NULL DEFAULT '',
	severity    TEXT    NOT NULL,
	message     TEXT    NOT NULL DEFAULT '',
	started     INTEGER NOT NULL,
	ended       INTEGER NOT NULL DEFAULT 0,
	acked_by    TEXT    NOT NULL DEFAULT '',
	acked_at    INTEGER NOT NULL DEFAULT 0,
	UNIQUE (instance_id, remote_id)
);
CREATE INDEX alerts_ended ON alerts (ended);
CREATE INDEX alerts_instance ON alerts (instance_id, id);
`,
	`
CREATE TABLE screens (
	id         INTEGER PRIMARY KEY AUTOINCREMENT,
	name       TEXT    NOT NULL,
	token_hash TEXT    NOT NULL UNIQUE,
	boards     TEXT    NOT NULL,
	seconds    INTEGER NOT NULL,
	theme      TEXT    NOT NULL,
	anonymous  INTEGER NOT NULL DEFAULT 0,
	created    INTEGER NOT NULL,
	last_seen  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX alerts_started ON alerts (started);
`,
	// accounts with roles, passkeys, two-factor sign-in, sign-out after inactivity
	`
ALTER TABLE users ADD COLUMN role           TEXT    NOT NULL DEFAULT 'viewer';
ALTER TABLE users ADD COLUMN last_login     INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN totp_secret    TEXT    NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN totp_last      INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN passkey_handle BLOB;
UPDATE users SET role = 'admin';
CREATE TABLE passkeys (
	id            INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id       INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	name          TEXT    NOT NULL,
	rp_id         TEXT    NOT NULL,
	credential_id BLOB    NOT NULL UNIQUE,
	data          BLOB    NOT NULL,
	sign_count    INTEGER NOT NULL DEFAULT 0,
	created       INTEGER NOT NULL,
	last_used     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX passkeys_user ON passkeys (user_id);
CREATE TABLE totp_recovery (
	user_id   INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
	code_hash TEXT    NOT NULL,
	PRIMARY KEY (user_id, code_hash)
) WITHOUT ROWID;
ALTER TABLE sessions ADD COLUMN passkey_id INTEGER REFERENCES passkeys (id) ON DELETE CASCADE;
ALTER TABLE sessions ADD COLUMN last_seen  INTEGER NOT NULL DEFAULT 0;
UPDATE sessions SET last_seen = created_at;
`,
}

// KindOutbox are the objects with the messages not delivered yet (core/outbox.go).
const KindOutbox = "outbox"

// ErrNotFound is returned when an object does not exist.
var ErrNotFound = errors.New("nicht gefunden")

// Store wraps the database.
type Store struct {
	db   *sql.DB
	path string
}

// Open opens (and migrates) the database file.
func Open(path string) (*Store, error) {
	// The database holds password hashes, tokens and customer data: readable by its owner
	// only, whatever the umask (SQLite creates the file and its -wal/-shm with 0644).
	if f, err := os.OpenFile(path, os.O_RDONLY|os.O_CREATE, 0o600); err == nil {
		f.Close()
	}
	for _, p := range []string{path, path + "-wal", path + "-shm"} {
		if fi, err := os.Stat(p); err == nil && fi.Mode().Perm()&0o077 != 0 {
			os.Chmod(p, 0o600)
		}
	}
	db, err := sql.Open("sqlite", "file:"+path+"?"+dsnOptions)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(4)
	s := &Store{db: db, path: path}
	if err := s.migrate(path); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

// Close closes the database.
func (s *Store) Close() error { return s.db.Close() }

// DBSize is the size of the database file in bytes (with the write-ahead log).
func (s *Store) DBSize() int64 {
	var n int64
	for _, p := range []string{s.path, s.path + "-wal"} {
		if fi, err := os.Stat(p); err == nil {
			n += fi.Size()
		}
	}
	return n
}

// backupPath is the copy of the database made before the last schema change.
func backupPath(path string) string { return path + ".bak" }

// backup writes a consistent copy of the database next to it (replacing the previous one).
func (s *Store) backup(path string) error {
	tmp := backupPath(path) + ".tmp"
	if err := s.CopyTo(context.Background(), tmp); err != nil {
		return err
	}
	return os.Rename(tmp, backupPath(path))
}

// CopyTo writes a consistent copy of the running database to path (replacing a file there).
func (s *Store) CopyTo(ctx context.Context, path string) error {
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	// Created here with the permissions of the database: it holds the same secrets. VACUUM INTO
	// accepts an existing empty file.
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	f.Close()
	if _, err := s.db.ExecContext(ctx, "VACUUM INTO ?", path); err != nil {
		os.Remove(path)
		return err
	}
	return nil
}

// CopyRaw copies the files of the database as they are into dir, for one too damaged for CopyTo.
// Writers wait meanwhile, so the database and its write-ahead log belong together as far as the
// damage allows.
func (s *Store) CopyRaw(ctx context.Context, dir string) error {
	if tx, err := s.db.BeginTx(ctx, nil); err == nil { // immediate, see dsnOptions
		defer tx.Rollback()
	} else if ctx.Err() != nil {
		return ctx.Err()
	} else {
		log.Printf("store: raw copy without a lock: %v", err)
	}
	for _, p := range []string{s.path, s.path + "-wal"} {
		if err := copyFile(ctx, p, filepath.Join(dir, filepath.Base(p))); err != nil && (p == s.path || !errors.Is(err, os.ErrNotExist)) {
			return err
		}
	}
	return nil
}

func copyFile(ctx context.Context, from, to string) error {
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(to, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	for err == nil {
		if err = ctx.Err(); err == nil {
			_, err = io.CopyN(out, in, 16<<20)
		}
	}
	if err == io.EOF {
		err = out.Sync()
	}
	return errors.Join(err, out.Close())
}

// Damaged reports whether err says that the database file itself is broken.
func Damaged(err error) bool {
	var se *sqlite.Error
	if !errors.As(err, &se) {
		return false
	}
	code := se.Code() & 0xff // without the extended part
	return code == sqlite3.SQLITE_CORRUPT || code == sqlite3.SQLITE_NOTADB
}

// Size is the size of the database in bytes, without its free pages.
func (s *Store) Size() (int64, error) {
	var n int64
	err := s.db.QueryRow("SELECT (page_count - freelist_count) * page_size FROM pragma_page_count, pragma_freelist_count, pragma_page_size").Scan(&n)
	return n, err
}

// SchemaVersion is the schema this server knows.
func SchemaVersion() int { return len(migrations) }

// Schema is the schema the database has: newer than SchemaVersion after a rollback of the server.
func (s *Store) Schema() (v int, err error) {
	err = s.db.QueryRow("PRAGMA user_version").Scan(&v)
	return v, err
}

// ErrNotRestorable is a database a server cannot run with; the text is for the user.
var ErrNotRestorable = errors.New("Die Sicherung passt nicht")

// PrepareRestore checks the database of a backup and brings it to the current schema, so the
// server cannot fail to start with it. Sign-ins of that time are over, and its messages that were
// not delivered yet are old news.
func PrepareRestore(path string) error {
	db, err := sql.Open("sqlite", "file:"+path+"?mode=ro")
	if err != nil {
		return err
	}
	var v int
	var check string
	err = errors.Join(db.QueryRow("PRAGMA user_version").Scan(&v), db.QueryRow("PRAGMA quick_check(1)").Scan(&check), db.Close())
	if err != nil {
		return err
	}
	switch {
	case check != "ok":
		return fmt.Errorf("database damaged: %s", check)
	case v < 1:
		return fmt.Errorf("%w: Sie enthält keine Daten der Zentrale.", ErrNotRestorable)
	case v > len(migrations):
		return fmt.Errorf("%w: Sie stammt von einer neueren Version. Bitte zuerst den Server aktualisieren.", ErrNotRestorable)
	}
	s, err := Open(path)
	if err != nil {
		return err
	}
	defer os.Remove(backupPath(path))
	var admins int
	err = s.db.QueryRow("SELECT COUNT(*) FROM users WHERE role = ?", RoleAdmin).Scan(&admins)
	if err == nil && admins == 0 {
		err = fmt.Errorf("%w: Sie enthält kein Konto eines Administrators.", ErrNotRestorable)
	}
	if err == nil {
		_, err = s.db.Exec("DELETE FROM sessions; DELETE FROM objects WHERE kind = ?", KindOutbox)
	}
	return errors.Join(err, s.Close())
}

func (s *Store) migrate(path string) error {
	var v int
	if err := s.db.QueryRow("PRAGMA user_version").Scan(&v); err != nil {
		return err
	}
	if v > len(migrations) {
		// An older server on a newer database, e.g. after a rollback to the previous image.
		// Migrations only add to the schema, so it can run; the backup has the state before.
		log.Printf("store: the database was changed by a newer server version (schema %d, known %d); state before that update: %s",
			v, len(migrations), backupPath(path))
	}
	if v > 0 && v < len(migrations) {
		// Going back to the previous image needs the state from before, too.
		if err := s.backup(path); err != nil {
			log.Printf("store: backup before the schema change failed: %v", err)
		}
	}
	for i := v; i < len(migrations); i++ {
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		if _, err := tx.Exec(migrations[i]); err != nil {
			tx.Rollback()
			return fmt.Errorf("migration %d: %w", i+1, err)
		}
		if _, err := tx.Exec(fmt.Sprintf("PRAGMA user_version = %d", i+1)); err != nil {
			tx.Rollback()
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	return nil
}

// ---- settings ----

// GetSetting decodes the JSON value of key into v. Missing keys leave v unchanged.
func (s *Store) GetSetting(key string, v any) error {
	var raw string
	err := s.db.QueryRow("SELECT value FROM settings WHERE key = ?", key).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return json.Unmarshal([]byte(raw), v)
}

// SetSetting stores v as JSON under key.
func (s *Store) SetSetting(key string, v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	_, err = s.db.Exec("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, string(b))
	return err
}

// ---- objects ----

// Put inserts or replaces an object.
func (s *Store) Put(kind, id string, v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	now := time.Now().UnixNano()
	_, err = s.db.Exec(`INSERT INTO objects (kind, id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
		ON CONFLICT (kind, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`, kind, id, string(b), now, now)
	return err
}

// Delete removes one object.
func (s *Store) Delete(kind, id string) error {
	_, err := s.db.Exec("DELETE FROM objects WHERE kind = ? AND id = ?", kind, id)
	return err
}

// List loads all objects of a kind in creation order.
func List[T any](s *Store, kind string) ([]T, error) {
	rows, err := s.db.Query("SELECT data FROM objects WHERE kind = ? ORDER BY created_at, id", kind)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []T{}
	for rows.Next() {
		var raw string
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var v T
		if err := json.Unmarshal([]byte(raw), &v); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// ---- users and sessions ----

// User is an account of the web UI.
type User struct {
	ID        int64
	Username  string
	Hash      string
	Role      string // RoleViewer, RoleOperator, RoleAdmin
	Created   int64
	LastLogin int64
	TOTP      string // secret of the two-factor sign-in (base32), "" = not set up
}

// UserCount returns the number of accounts.
func (s *Store) UserCount() (int, error) {
	var n int
	err := s.db.QueryRow("SELECT COUNT(*) FROM users").Scan(&n)
	return n, err
}

// CreateUser adds an administrator (the first account).
func (s *Store) CreateUser(username, hash string) (int64, error) {
	return s.CreateUserRole(username, hash, RoleAdmin)
}

// CreateUserRole adds an account.
func (s *Store) CreateUserRole(username, hash, role string) (int64, error) {
	res, err := s.db.Exec("INSERT INTO users (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)", username, hash, role, time.Now().Unix())
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// UserByName finds an account by name.
func (s *Store) UserByName(username string) (User, error) {
	return scanUser(s.db.QueryRow("SELECT "+userColumns+" FROM users WHERE username = ?", username))
}

// UserByID finds an account by id.
func (s *Store) UserByID(id int64) (User, error) {
	return scanUser(s.db.QueryRow("SELECT "+userColumns+" FROM users WHERE id = ?", id))
}

// SetPassword replaces the password hash and ends all other sessions of the user, both or nothing.
// oldHash is the hash the old password was checked against ("" = an administrator sets a new one):
// ErrNotFound when it is no longer valid – somebody who only knows the old password must not undo
// a change made at the same time.
func (s *Store) SetPassword(userID int64, oldHash, hash, keepToken string) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := affected(tx.Exec("UPDATE users SET password_hash = ? WHERE id = ? AND (? = '' OR password_hash = ?)", hash, userID, oldHash, oldHash)); err != nil {
		return err
	}
	if _, err := tx.Exec("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", userID, HashToken(keepToken)); err != nil {
		return err
	}
	return tx.Commit()
}

// HashToken is the hex SHA-256 under which tokens are stored.
func HashToken(token string) string {
	h := sha256.Sum256([]byte(token))
	return hex.EncodeToString(h[:])
}

// CreateSession stores a new session token. passkeyID is the passkey used to sign in, 0 for a
// password; the session ends when that passkey is removed (and cannot start once it is gone).
func (s *Store) CreateSession(token string, userID, passkeyID int64, ttl time.Duration) error {
	now := time.Now()
	_, err := s.db.Exec("INSERT INTO sessions (token_hash, user_id, passkey_id, created_at, expires_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)",
		HashToken(token), userID, sql.NullInt64{Int64: passkeyID, Valid: passkeyID != 0}, now.Unix(), now.Add(ttl).Unix(), now.Unix())
	return err
}

// CreatePasswordSession stores a session for a user whose password was checked against u.Hash.
// ErrNotFound: the password was changed since – checking it (and waiting for the second factor)
// takes a while, and the change must end this sign-in like all others.
func (s *Store) CreatePasswordSession(token string, u User, ttl time.Duration) error {
	now := time.Now()
	return affected(s.db.Exec(`INSERT INTO sessions (token_hash, user_id, passkey_id, created_at, expires_at, last_seen)
		SELECT ?, id, NULL, ?, ?, ? FROM users WHERE id = ? AND password_hash = ?`,
		HashToken(token), now.Unix(), now.Add(ttl).Unix(), now.Unix(), u.ID, u.Hash))
}

// SessionLimits end a session after Idle without use and at the latest Max after sign-in
// (0: no limit of that kind).
type SessionLimits struct{ Idle, Max time.Duration }

// valid is the condition (with its arguments) of a session that has not ended at now.
func (lim SessionLimits) valid(now int64) (string, []any) {
	q, args := "expires_at > ?", []any{now}
	if lim.Max > 0 {
		q += " AND created_at > ?"
		args = append(args, now-int64(lim.Max.Seconds()))
	}
	if lim.Idle > 0 {
		q += " AND last_seen > ?"
		args = append(args, now-int64(lim.Idle.Seconds()))
	}
	return q, args
}

// Session is a valid session: its user and how long it still lasts.
type Session struct {
	User User
	Left int64 // seconds until it ends unless it is used
	Max  bool  // Left is bound by the maximum duration: using the session does not renew it
}

// Session returns a valid session.
func (s *Store) Session(token string, lim SessionLimits) (Session, error) {
	now := time.Now().Unix()
	q, args := lim.valid(now)
	var id, created, end, seen int64
	err := s.db.QueryRow("SELECT user_id, created_at, expires_at, last_seen FROM sessions WHERE token_hash = ? AND "+q,
		append([]any{HashToken(token)}, args...)...).Scan(&id, &created, &end, &seen)
	if errors.Is(err, sql.ErrNoRows) {
		return Session{}, ErrNotFound
	}
	if err != nil {
		return Session{}, err
	}
	u, err := s.UserByID(id)
	if err != nil {
		return Session{}, err
	}
	if lim.Max > 0 {
		end = min(end, created+int64(lim.Max.Seconds()))
	}
	ss := Session{User: u, Left: end - now, Max: true}
	if idle := seen + int64(lim.Idle.Seconds()) - now; lim.Idle > 0 && idle < ss.Left {
		ss.Left, ss.Max = idle, false
	}
	return ss, nil
}

// TouchSession notes that a session was used (a write at most every 15 seconds). One that has
// ended under lim is not renewed: it must never come back.
func (s *Store) TouchSession(token string, lim SessionLimits) error {
	now := time.Now().Unix()
	q, args := lim.valid(now)
	_, err := s.db.Exec("UPDATE sessions SET last_seen = ? WHERE token_hash = ? AND last_seen < ? AND "+q,
		append([]any{now, HashToken(token), now - 15}, args...)...)
	return err
}

// DeleteSession ends a session.
func (s *Store) DeleteSession(token string) error {
	_, err := s.db.Exec("DELETE FROM sessions WHERE token_hash = ?", HashToken(token))
	return err
}

// PruneSessions removes the sessions that have ended under lim.
func (s *Store) PruneSessions(lim SessionLimits) error {
	q, args := lim.valid(time.Now().Unix())
	_, err := s.db.Exec("DELETE FROM sessions WHERE NOT ("+q+")", args...)
	return err
}

// ---- events ----

// Event is an entry of the event log.
type Event struct {
	ID         int64  `json:"id"`
	TS         int64  `json:"ts"`
	Severity   string `json:"severity"` // info, warning, critical
	Source     string `json:"source"`
	Title      string `json:"title"`
	Body       string `json:"body"`
	InstanceID string `json:"instance_id,omitempty"`
}

// AddEvent appends to the event log.
func (s *Store) AddEvent(e Event) (Event, error) {
	if e.TS == 0 {
		e.TS = time.Now().Unix()
	}
	res, err := s.db.Exec("INSERT INTO events (ts, severity, source, title, body, instance_id) VALUES (?, ?, ?, ?, ?, ?)",
		e.TS, e.Severity, e.Source, e.Title, e.Body, e.InstanceID)
	if err != nil {
		return e, err
	}
	e.ID, _ = res.LastInsertId()
	return e, nil
}

// ReplaceEvents replaces the whole event log (sample data of the public demo, in its
// temporary database).
func (s *Store) ReplaceEvents(list []Event) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec("DELETE FROM events"); err != nil {
		return err
	}
	for _, e := range list {
		if _, err := tx.Exec("INSERT INTO events (ts, severity, source, title, body, instance_id) VALUES (?, ?, ?, ?, ?, ?)",
			e.TS, e.Severity, e.Source, e.Title, e.Body, e.InstanceID); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// EventQuery filters Events.
type EventQuery struct {
	MinSeverity string // "", warning, critical
	InstanceID  string
	Before      int64 // id, for paging
	Limit       int   // <= 0: 50
}

// Events lists the newest events.
func (s *Store) Events(ctx context.Context, q EventQuery) ([]Event, error) {
	if q.Limit <= 0 {
		q.Limit = 50
	}
	sqlq := "SELECT id, ts, severity, source, title, body, instance_id FROM events WHERE 1=1"
	args := []any{}
	switch q.MinSeverity {
	case "warning":
		sqlq += " AND severity IN ('warning','critical')"
	case "critical":
		sqlq += " AND severity = 'critical'"
	}
	if q.InstanceID != "" {
		sqlq += " AND instance_id = ?"
		args = append(args, q.InstanceID)
	}
	if q.Before > 0 {
		sqlq += " AND id < ?"
		args = append(args, q.Before)
	}
	sqlq += " ORDER BY id DESC LIMIT ?"
	args = append(args, q.Limit)
	rows, err := s.db.QueryContext(ctx, sqlq, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Event{}
	for rows.Next() {
		var e Event
		if err := rows.Scan(&e.ID, &e.TS, &e.Severity, &e.Source, &e.Title, &e.Body, &e.InstanceID); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// ---- statuses ----

// SaveStatus stores the status (with the last summary) of an instance.
func (s *Store) SaveStatus(st model.InstanceStatus) error {
	b, err := json.Marshal(st)
	if err != nil {
		return err
	}
	_, err = s.db.Exec("INSERT INTO statuses (instance_id, data) VALUES (?, ?) ON CONFLICT (instance_id) DO UPDATE SET data = excluded.data", st.ID, string(b))
	return err
}

// Statuses loads all stored statuses by instance id.
func (s *Store) Statuses() (map[string]model.InstanceStatus, error) {
	rows, err := s.db.Query("SELECT data FROM statuses")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]model.InstanceStatus{}
	for rows.Next() {
		var raw string
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var st model.InstanceStatus
		if err := json.Unmarshal([]byte(raw), &st); err != nil {
			continue // a broken row must not keep the Zentrale from starting
		}
		out[st.ID] = st
	}
	return out, rows.Err()
}

// DeleteInstanceData removes status, history and alerts of a deleted instance (events stay).
func (s *Store) DeleteInstanceData(id string) error {
	for _, q := range []string{"DELETE FROM statuses WHERE instance_id = ?", "DELETE FROM history WHERE instance_id = ?",
		"DELETE FROM alerts WHERE instance_id = ?"} {
		if _, err := s.db.Exec(q, id); err != nil {
			return err
		}
	}
	return nil
}

// ---- history ----

// Point is one state sample of an instance.
type Point struct {
	TS    int64  `json:"ts"`
	State string `json:"state"`
}

// AddHistory records the state of an instance at ts.
func (s *Store) AddHistory(id string, ts int64, state string) error {
	_, err := s.db.Exec("INSERT INTO history (instance_id, ts, state) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET state = excluded.state", id, ts, state)
	return err
}

// EnsureHistory notes the current state of an instance that has no history at all.
func (s *Store) EnsureHistory(id string, since int64, state string) error {
	_, err := s.db.Exec("INSERT INTO history (instance_id, ts, state) SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM history WHERE instance_id = ?1)", id, since, state)
	return err
}

// pruneHistory keeps the last point before ?1 of every instance: its state goes on from there.
const pruneHistory = `DELETE FROM history WHERE ts < ?1
	AND EXISTS (SELECT 1 FROM history h WHERE h.instance_id = history.instance_id AND h.ts > history.ts AND h.ts < ?1)`

// History returns the samples of an instance since from (plus the last one before it, so
// the first interval has a state), oldest first.
func (s *Store) History(ctx context.Context, id string, from int64) ([]Point, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT ts, state FROM (SELECT ts, state FROM history WHERE instance_id = ? AND ts < ? ORDER BY ts DESC LIMIT 1)
		UNION ALL
		SELECT ts, state FROM (SELECT ts, state FROM history WHERE instance_id = ? AND ts >= ? ORDER BY ts)`, id, from, id, from)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Point{}
	for rows.Next() {
		var p Point
		if err := rows.Scan(&p.TS, &p.State); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// Prune removes history, ended alerts and events older than maxAge.
func (s *Store) Prune(maxAge time.Duration) error {
	cut := time.Now().Add(-maxAge).Unix()
	for _, q := range []string{pruneHistory, "DELETE FROM alerts WHERE ended > 0 AND ended < ?",
		"DELETE FROM events WHERE ts < ?"} {
		if _, err := s.db.Exec(q, cut); err != nil {
			return err
		}
	}
	return nil
}
