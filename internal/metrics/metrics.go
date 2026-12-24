// Package metrics keeps the checks and measured values the containers send: the latest checks
// of every device and the history of every time series. They live in a database of their own.
// It grows with the number of customers, can be lost without harm and so is not part of the
// backups of the Zentrale.
package metrics

import (
	"cmp"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync"
	"unicode/utf8"

	_ "modernc.org/sqlite"

	"pk95zentrale/internal/model"
)

// DBFile is the name of the database in the data directory.
const DBFile = "metrics.db"

const (
	hour = 3600
	day  = 86400

	// How long the values are kept: as they came, per hour and per day.
	rawKeep  = 3 * day
	hourKeep = 60 * day
	dayKeep  = 400 * day

	// maxSeries bounds the series of one customer, maxFuture how far the clock of a container
	// may be ahead.
	maxSeries = 50000
	maxFuture = hour

	// Characters of the names of a series, with some room above what a container allows itself
	// (pk95monitoring/internal/model/limits.go: 200, 64 and 16). Longer ones are not stored.
	maxKeyLen  = 250
	maxNameLen = 100
	maxUnitLen = 32
	// maxValue is beyond everything that is measured, but leaves room to add up a year of it.
	maxValue = 1e30
)

const schema = `
CREATE TABLE IF NOT EXISTS devices (
	instance TEXT    NOT NULL,
	id       TEXT    NOT NULL,
	parent   TEXT    NOT NULL,
	ts       INTEGER NOT NULL,
	data     TEXT    NOT NULL,
	PRIMARY KEY (instance, id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS series (
	id         INTEGER PRIMARY KEY AUTOINCREMENT,
	instance   TEXT    NOT NULL,
	device     TEXT    NOT NULL,
	name       TEXT    NOT NULL,
	part       TEXT    NOT NULL,
	unit       TEXT    NOT NULL,
	check_key  TEXT    NOT NULL,
	last_ts    INTEGER NOT NULL,
	last_value REAL    NOT NULL,
	UNIQUE (instance, device, name, part)
);
CREATE TABLE IF NOT EXISTS samples (
	series INTEGER NOT NULL,
	ts     INTEGER NOT NULL,
	value  REAL    NOT NULL,
	PRIMARY KEY (series, ts)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS rollups (
	series INTEGER NOT NULL,
	res    INTEGER NOT NULL,
	ts     INTEGER NOT NULL,
	min    REAL    NOT NULL,
	max    REAL    NOT NULL,
	sum    REAL    NOT NULL,
	cnt    INTEGER NOT NULL,
	PRIMARY KEY (series, res, ts)
) WITHOUT ROWID;`

const addRollup = `INSERT INTO rollups (series, res, ts, min, max, sum, cnt) VALUES (?1, ?2, ?3, ?4, ?4, ?4, 1)
	ON CONFLICT DO UPDATE SET min = MIN(min, excluded.min), max = MAX(max, excluded.max), sum = sum + excluded.sum, cnt = cnt + 1`

// DB is the database of the values.
type DB struct {
	db  *sql.DB
	wmu sync.Mutex // one writer at a time
}

// Open opens the database, creating it when needed. One that cannot be used is put aside as
// path.broken: the values are not worth a Zentrale that does not start.
func Open(path string) (*DB, error) {
	m, err := open(path)
	if err == nil {
		return m, nil
	}
	if _, serr := os.Stat(path); serr != nil {
		return nil, err
	}
	log.Printf("metrics: %v, starting with an empty database (the old one: %s.broken)", err, path)
	for _, x := range []string{"-wal", "-shm"} {
		_ = os.Remove(path + x)
	}
	if rerr := os.Rename(path, path+".broken"); rerr != nil {
		return nil, err
	}
	return open(path)
}

func open(path string) (*DB, error) {
	// The values belong to the customers: readable by the owner only. SQLite gives -wal and -shm
	// the rights of the database, so it must have the right ones before it is opened first.
	if f, err := os.OpenFile(path, os.O_RDONLY|os.O_CREATE, 0o600); err == nil {
		f.Close()
	}
	for _, p := range []string{path, path + "-wal", path + "-shm"} {
		if fi, err := os.Stat(p); err == nil && fi.Mode().Perm()&0o077 != 0 {
			_ = os.Chmod(p, 0o600)
		}
	}
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_txlock=immediate")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(4)
	if _, err := db.Exec(schema); err != nil {
		db.Close()
		return nil, fmt.Errorf("open %s: %w", path, err)
	}
	return &DB{db: db}, nil
}

// Close closes the database after the write under way.
func (m *DB) Close() error {
	m.wmu.Lock()
	defer m.wmu.Unlock()
	return m.db.Close()
}

// Series is one time series of a device.
type Series struct {
	ID       int64   `json:"id"`
	Device   string  `json:"device"`
	Name     string  `json:"name"`
	Instance string  `json:"instance"` // which one: "C:", "eth0", …
	Unit     string  `json:"unit"`
	CheckKey string  `json:"check_key"`
	LastTS   int64   `json:"last_ts"`
	Last     float64 `json:"last_value"`
}

type key struct{ device, name, part string }

func seriesOf(q interface {
	Query(string, ...any) (*sql.Rows, error)
}, instance string, where string, args ...any) ([]Series, error) {
	rows, err := q.Query("SELECT id, device, name, part, unit, check_key, last_ts, last_value FROM series WHERE instance = ?"+where+
		" ORDER BY device, name, part", append([]any{instance}, args...)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Series{}
	for rows.Next() {
		var s Series
		if err := rows.Scan(&s.ID, &s.Device, &s.Name, &s.Instance, &s.Unit, &s.CheckKey, &s.LastTS, &s.Last); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func in(n int) string { return "(?" + strings.Repeat(", ?", n-1) + ")" }

func anys[T any](list []T) []any {
	out := make([]any, len(list))
	for i, v := range list {
		out[i] = v
	}
	return out
}

// Write stores what a customer sent at now: the checks replace the ones before, values that are
// newer than the last one of their series are added to the history.
func (m *DB) Write(instance string, now int64, devs []model.DeviceDetail) error {
	data := make([]string, len(devs))
	for i, d := range devs { // before the lock, the others wait
		b, err := json.Marshal(d)
		if err != nil {
			return err
		}
		data[i] = string(b)
	}
	m.wmu.Lock()
	defer m.wmu.Unlock()
	tx, err := m.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if _, err := tx.Exec("DELETE FROM devices WHERE instance = ?", instance); err != nil {
		return err
	}
	for i, d := range devs {
		if _, err := tx.Exec("INSERT OR REPLACE INTO devices (instance, id, parent, ts, data) VALUES (?, ?, ?, ?, ?)", instance, d.ID, d.Parent, now, data[i]); err != nil {
			return err
		}
	}

	w, err := newWriter(tx, instance)
	if err != nil {
		return err
	}
	w.seen = map[*Series]bool{}
	for _, d := range devs {
		for _, c := range d.Checks {
			for _, v := range c.Values {
				if v.Time <= now-rawKeep || v.Time > now+maxFuture {
					continue
				}
				if err := w.add(d.ID, c.Key, v, true); err != nil {
					return err
				}
			}
		}
	}
	if w.dropped > 0 {
		log.Printf("metrics: customer %s has %d series, the limit; %d values of new ones dropped", instance, len(w.known), w.dropped)
	}
	return tx.Commit()
}

type writer struct {
	instance                     string
	known                        map[key]*Series
	create, update, sample, roll *sql.Stmt
	dropped                      int
	back                         bool             // values may be older than the last one (Backfill)
	seen                         map[*Series]bool // series that got their value of this push
}

func newWriter(tx *sql.Tx, instance string) (*writer, error) {
	list, err := seriesOf(tx, instance, "")
	if err != nil {
		return nil, err
	}
	w := &writer{instance: instance, known: make(map[key]*Series, len(list))}
	for i, s := range list {
		w.known[key{s.Device, s.Name, s.Instance}] = &list[i]
	}
	for _, p := range []struct {
		st **sql.Stmt
		q  string
	}{
		{&w.create, "INSERT INTO series (instance, device, name, part, unit, check_key, last_ts, last_value) VALUES (?, ?, ?, ?, ?, ?, 0, 0)"},
		{&w.update, "UPDATE series SET unit = ?, check_key = ?, last_ts = ?, last_value = ? WHERE id = ?"},
		{&w.sample, "INSERT OR REPLACE INTO samples (series, ts, value) VALUES (?, ?, ?)"},
		{&w.roll, addRollup},
	} {
		if *p.st, err = tx.Prepare(p.q); err != nil {
			return nil, err
		}
	}
	return w, nil
}

func tooLong(s string, n int) bool { return len(s) > n && utf8.RuneCountInString(s) > n }

// add stores one value; raw also as a sample, else only in the values per hour and day.
func (w *writer) add(device, checkKey string, v model.Value, raw bool) error {
	if math.IsNaN(v.Value) || math.Abs(v.Value) > maxValue || v.Name == "" {
		return nil
	}
	part := v.Instance
	if v.Series != "" {
		part = v.Series
	}
	if tooLong(v.Name, maxNameLen) || tooLong(part, maxKeyLen) || tooLong(checkKey, maxKeyLen) || tooLong(v.Unit, maxUnitLen) {
		return nil
	}
	k := key{device, v.Name, part}
	s := w.known[k]
	if s == nil {
		if len(w.known) >= maxSeries {
			w.dropped++
			return nil
		}
		res, err := w.create.Exec(w.instance, device, v.Name, part, v.Unit, checkKey)
		if err != nil {
			return err
		}
		s = &Series{}
		if s.ID, err = res.LastInsertId(); err != nil {
			return err
		}
		w.known[k] = s
	}
	if w.seen != nil {
		if w.seen[s] {
			return nil
		}
		w.seen[s] = true
	}
	if v.Time > s.LastTS {
		s.LastTS = v.Time
		if _, err := w.update.Exec(v.Unit, checkKey, v.Time, v.Value, s.ID); err != nil {
			return err
		}
	} else if !w.back {
		return nil // measured less often than sent
	}
	if raw {
		if _, err := w.sample.Exec(s.ID, v.Time, v.Value); err != nil {
			return err
		}
	}
	for _, res := range []int64{hour, day} {
		if _, err := w.roll.Exec(s.ID, res, v.Time-v.Time%res, v.Value); err != nil {
			return err
		}
	}
	return nil
}

// Backfill writes made up history before now for a customer without any (demo). at returns the
// devices at a time.
func (m *DB) Backfill(ctx context.Context, instance string, now int64, days int, at func(ts int64) []model.DeviceDetail) error {
	m.wmu.Lock()
	defer m.wmu.Unlock()
	tx, err := m.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var old int
	if err := tx.QueryRow("SELECT COUNT(*) FROM (SELECT 1 FROM rollups WHERE res = ? AND ts < ? AND series IN (SELECT id FROM series WHERE instance = ?) LIMIT 1)",
		day, now-day, instance).Scan(&old); err != nil || old > 0 {
		return err
	}
	w, err := newWriter(tx, instance)
	if err != nil {
		return err
	}
	w.back = true
	for ts := now - int64(days)*day; ts < now; {
		if err := ctx.Err(); err != nil {
			return err
		}
		raw := ts > now-day
		for _, d := range at(ts) {
			for _, c := range d.Checks {
				for _, v := range c.Values {
					v.Time = ts
					if err := w.add(d.ID, c.Key, v, raw); err != nil {
						return err
					}
				}
			}
		}
		switch {
		case raw:
			ts += 300
		case ts > now-7*day:
			ts += hour
		default:
			ts += 2 * hour
		}
	}
	return tx.Commit()
}

// Device returns the latest checks of a device and of the agents attached to it, and when they
// arrived (0 = never).
func (m *DB) Device(instance, device string) ([]model.DeviceDetail, int64, error) {
	return m.details("instance = ?1 AND (id = ?2 OR parent = ?2) ORDER BY id <> ?2, id", instance, device)
}

// Devices returns the latest checks of all devices of a customer.
func (m *DB) Devices(instance string) ([]model.DeviceDetail, error) {
	list, _, err := m.details("instance = ?1 ORDER BY id", instance)
	return list, err
}

func (m *DB) details(where string, args ...any) ([]model.DeviceDetail, int64, error) {
	rows, err := m.db.Query("SELECT ts, data FROM devices WHERE "+where, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out, ts := []model.DeviceDetail{}, int64(0)
	for rows.Next() {
		var data string
		var d model.DeviceDetail
		if err := rows.Scan(&ts, &data); err != nil {
			return nil, 0, err
		}
		if err := json.Unmarshal([]byte(data), &d); err != nil {
			return nil, 0, err
		}
		out = append(out, d)
	}
	return out, ts, rows.Err()
}

// SeriesList returns the series of devices of a customer that got values in the last days.
func (m *DB) SeriesList(instance string, now int64, devices ...string) ([]Series, error) {
	if len(devices) == 0 {
		return []Series{}, nil
	}
	return seriesOf(m.db, instance, " AND last_ts > ? AND device IN "+in(len(devices)), append([]any{now - 30*day}, anys(devices)...)...)
}

// Point is one bucket of a series. It is encoded as [ts, avg, min, max].
type Point struct {
	TS            int64
	Avg, Min, Max float64
}

// MarshalJSON encodes the point as a compact array.
func (p Point) MarshalJSON() ([]byte, error) {
	b := strconv.AppendInt([]byte{'['}, p.TS, 10)
	for _, v := range [3]float64{p.Avg, p.Min, p.Max} {
		b = strconv.AppendFloat(append(b, ','), v, 'g', -1, 64)
	}
	return append(b, ']'), nil
}

// History is the course of one series; Step is the usual distance of its points in seconds.
type History struct {
	Series
	Step   int64   `json:"step"`
	Points []Point `json:"points"`
}

// wantPoints is about how many points a chart gets at most.
const wantPoints = 500

// Query returns the course of series of a customer from from to to (unix seconds), in points of
// at least the resolution still kept for that time. IDs of other customers are left out.
func (m *DB) Query(instance string, ids []int64, from, to, now int64) ([]History, error) {
	out := []History{}
	if len(ids) == 0 || to < from {
		return out, nil
	}
	list, err := seriesOf(m.db, instance, " AND id IN "+in(len(ids)), anys(ids)...)
	if err != nil || len(list) == 0 {
		return out, err
	}
	src, res := "SELECT series, ts, value AS mn, value AS mx, value AS sm, 1 AS c FROM samples WHERE", int64(1)
	if from < now-rawKeep || to-from > rawKeep {
		res = hour
		if from < now-hourKeep || to-from > hourKeep {
			res = day
		}
		src = fmt.Sprintf("SELECT series, ts, min AS mn, max AS mx, sum AS sm, cnt AS c FROM rollups WHERE res = %d AND", res)
	}
	step := max(res, (to-from)/wantPoints)
	step = (step + res - 1) / res * res
	pos := make(map[int64]int, len(list))
	args := []any{step, from - from%res, to}
	for i, s := range list {
		pos[s.ID] = i
		out = append(out, History{Series: s, Step: step, Points: []Point{}})
		args = append(args, s.ID)
	}
	rows, err := m.db.Query("SELECT series, (ts / ?1) * ?1 AS b, SUM(sm) / SUM(c), MIN(mn), MAX(mx) FROM ("+src+
		" ts >= ?2 AND ts <= ?3 AND series IN "+numbered(4, len(list))+") GROUP BY series, b ORDER BY series, b", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var p Point
		if err := rows.Scan(&id, &p.TS, &p.Avg, &p.Min, &p.Max); err != nil {
			return nil, err
		}
		h := &out[pos[id]]
		h.Points = append(h.Points, p)
	}
	for i := range out {
		out[i].Step = max(step, spacing(out[i].Points))
	}
	return out, rows.Err()
}

func numbered(from, n int) string {
	b := make([]string, n)
	for i := range b {
		b[i] = "?" + strconv.Itoa(from+i)
	}
	return "(" + strings.Join(b, ", ") + ")"
}

// spacing is the median distance of the points: values come as often as the container sends
// and the device is asked, which only the values themselves tell.
func spacing(pts []Point) int64 {
	if len(pts) < 3 {
		return 0
	}
	d := make([]int64, len(pts)-1)
	for i := range d {
		d[i] = pts[i+1].TS - pts[i].TS
	}
	slices.SortFunc(d, cmp.Compare[int64])
	return d[len(d)/2]
}

// Delete removes everything of a customer.
func (m *DB) Delete(instance string) error {
	m.wmu.Lock()
	defer m.wmu.Unlock()
	tx, err := m.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, q := range []string{"DELETE FROM samples WHERE series IN (SELECT id FROM series WHERE instance = ?)",
		"DELETE FROM rollups WHERE series IN (SELECT id FROM series WHERE instance = ?)",
		"DELETE FROM series WHERE instance = ?", "DELETE FROM devices WHERE instance = ?"} {
		if _, err := tx.Exec(q, instance); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// Prune removes values past their time and all customers that are not in keep. It works customer
// by customer, so that writing goes on in between.
func (m *DB) Prune(now int64, keep []string) error {
	rows, err := m.db.Query("SELECT instance FROM series UNION SELECT instance FROM devices")
	if err != nil {
		return err
	}
	var all []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		all = append(all, id)
	}
	if err := cmp.Or(rows.Err(), rows.Close()); err != nil {
		return err
	}
	for _, id := range all {
		if slices.Contains(keep, id) {
			err = m.pruneOne(id, now)
		} else {
			err = m.Delete(id)
		}
		if err != nil {
			return err
		}
	}
	return nil
}

func (m *DB) pruneOne(instance string, now int64) error {
	m.wmu.Lock()
	defer m.wmu.Unlock()
	list, err := seriesOf(m.db, instance, "")
	if err != nil {
		return err
	}
	tx, err := m.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	samples, err := tx.Prepare("DELETE FROM samples WHERE series = ? AND ts < ?")
	if err != nil {
		return err
	}
	rollups, err := tx.Prepare("DELETE FROM rollups WHERE series = ? AND res = ? AND ts < ?")
	if err != nil {
		return err
	}
	for _, s := range list {
		if _, err := samples.Exec(s.ID, now-rawKeep); err != nil {
			return err
		}
		if _, err := rollups.Exec(s.ID, hour, now-hourKeep-hour); err != nil {
			return err
		}
		if _, err := rollups.Exec(s.ID, day, now-dayKeep-day); err != nil {
			return err
		}
		if s.LastTS < now-dayKeep {
			if _, err := tx.Exec("DELETE FROM series WHERE id = ?", s.ID); err != nil {
				return err
			}
		}
	}
	return tx.Commit()
}
