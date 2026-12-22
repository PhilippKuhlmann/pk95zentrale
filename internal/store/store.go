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
	"os"
	"time"

	_ "modernc.org/sqlite"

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
}

// ErrNotFound is returned when an object does not exist.
var ErrNotFound = errors.New("nicht gefunden")

// Store wraps the database.
type Store struct {
	db   *sql.DB
	path string
}

// Open opens (and migrates) the database file.
func Open(path string) (*Store, error) {
	db, err := sql.Open("sqlite", "file:"+path+"?"+dsnOptions)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(4)
	s := &Store{db: db, path: path}
	if err := s.migrate(); err != nil {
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

func (s *Store) migrate() error {
	var v int
	if err := s.db.QueryRow("PRAGMA user_version").Scan(&v); err != nil {
		return err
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
	ID       int64
	Username string
	Hash     string
}

// UserCount returns the number of accounts.
func (s *Store) UserCount() (int, error) {
	var n int
	err := s.db.QueryRow("SELECT COUNT(*) FROM users").Scan(&n)
	return n, err
}

// CreateUser adds an account.
func (s *Store) CreateUser(username, hash string) (int64, error) {
	res, err := s.db.Exec("INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)", username, hash, time.Now().Unix())
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// UserByName finds an account by name.
func (s *Store) UserByName(username string) (User, error) {
	var u User
	err := s.db.QueryRow("SELECT id, username, password_hash FROM users WHERE username = ?", username).Scan(&u.ID, &u.Username, &u.Hash)
	if errors.Is(err, sql.ErrNoRows) {
		return u, ErrNotFound
	}
	return u, err
}

// UserByID finds an account by id.
func (s *Store) UserByID(id int64) (User, error) {
	var u User
	err := s.db.QueryRow("SELECT id, username, password_hash FROM users WHERE id = ?", id).Scan(&u.ID, &u.Username, &u.Hash)
	if errors.Is(err, sql.ErrNoRows) {
		return u, ErrNotFound
	}
	return u, err
}

// SetPassword replaces the password hash and ends all other sessions of the user.
func (s *Store) SetPassword(userID int64, hash, keepToken string) error {
	if _, err := s.db.Exec("UPDATE users SET password_hash = ? WHERE id = ?", hash, userID); err != nil {
		return err
	}
	_, err := s.db.Exec("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", userID, HashToken(keepToken))
	return err
}

// HashToken is the hex SHA-256 under which tokens are stored.
func HashToken(token string) string {
	h := sha256.Sum256([]byte(token))
	return hex.EncodeToString(h[:])
}

// CreateSession stores a new session token.
func (s *Store) CreateSession(token string, userID int64, ttl time.Duration) error {
	now := time.Now()
	_, err := s.db.Exec("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
		HashToken(token), userID, now.Unix(), now.Add(ttl).Unix())
	return err
}

// SessionUser returns the user of a valid session.
func (s *Store) SessionUser(token string) (User, error) {
	var id int64
	err := s.db.QueryRow("SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?", HashToken(token), time.Now().Unix()).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, ErrNotFound
	}
	if err != nil {
		return User{}, err
	}
	return s.UserByID(id)
}

// DeleteSession ends a session.
func (s *Store) DeleteSession(token string) error {
	_, err := s.db.Exec("DELETE FROM sessions WHERE token_hash = ?", HashToken(token))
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

// Prune removes history, ended alerts and events older than maxAge and expired sessions.
func (s *Store) Prune(maxAge time.Duration) error {
	cut := time.Now().Add(-maxAge).Unix()
	for _, q := range []string{pruneHistory, "DELETE FROM alerts WHERE ended > 0 AND ended < ?",
		"DELETE FROM events WHERE ts < ?"} {
		if _, err := s.db.Exec(q, cut); err != nil {
			return err
		}
	}
	_, err := s.db.Exec("DELETE FROM sessions WHERE expires_at <= ?", time.Now().Unix())
	return err
}
