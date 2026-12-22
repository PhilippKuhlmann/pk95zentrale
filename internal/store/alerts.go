package store

import (
	"context"
	"database/sql"
	"strings"
	"time"

	"pk95zentrale/internal/model"
)

// Alert is an alert of an instance as mirrored by the Zentrale. RemoteID is the alert id in
// the container; ID is the Zentrale's own.
type Alert struct {
	ID         int64  `json:"id"`
	InstanceID string `json:"instance_id"`
	RemoteID   int64  `json:"remote_id"`
	DeviceID   string `json:"device_id"`
	DeviceName string `json:"device_name"`
	CheckKey   string `json:"check_key"`
	CheckName  string `json:"check_name"`
	Severity   string `json:"severity"` // warn or crit
	Message    string `json:"message"`
	Started    int64  `json:"started"`
	Ended      int64  `json:"ended"` // 0 = still active
	AckedBy    string `json:"acked_by,omitempty"`
	AckedAt    int64  `json:"acked_at,omitempty"`
}

const alertCols = "id, instance_id, remote_id, device_id, device_name, check_key, check_name, severity, message, started, ended, acked_by, acked_at"

func scanAlerts(rows *sql.Rows) ([]Alert, error) {
	defer rows.Close()
	out := []Alert{}
	for rows.Next() {
		var a Alert
		if err := rows.Scan(&a.ID, &a.InstanceID, &a.RemoteID, &a.DeviceID, &a.DeviceName, &a.CheckKey, &a.CheckName,
			&a.Severity, &a.Message, &a.Started, &a.Ended, &a.AckedBy, &a.AckedAt); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

// SyncAlerts brings the mirror of an instance in line with its active alerts: unknown ones
// are inserted (returned as opened, also when only the severity rose), known ones updated,
// and open ones the instance no longer reports are ended at now (returned as closed).
func (s *Store) SyncAlerts(instanceID string, active []model.Alert, now int64) (opened, closed []Alert, err error) {
	tx, err := s.db.Begin()
	if err != nil {
		return nil, nil, err
	}
	defer tx.Rollback()
	rows, err := tx.Query("SELECT "+alertCols+" FROM alerts WHERE instance_id = ? AND ended = 0", instanceID)
	if err != nil {
		return nil, nil, err
	}
	open, err := scanAlerts(rows)
	if err != nil {
		return nil, nil, err
	}
	known := map[int64]Alert{}
	for _, a := range open {
		known[a.RemoteID] = a
	}
	seen := map[int64]bool{}
	for _, r := range active {
		if r.Ended != 0 || seen[r.ID] {
			continue
		}
		seen[r.ID] = true
		a := Alert{InstanceID: instanceID, RemoteID: r.ID, DeviceID: r.DeviceID, DeviceName: r.DeviceName, CheckKey: r.CheckKey,
			CheckName: r.CheckName, Severity: r.Severity, Message: r.Message, Started: r.Started, AckedBy: r.AckedBy, AckedAt: r.AckedAt}
		old, ok := known[r.ID]
		if ok && (old.DeviceID != r.DeviceID || old.CheckKey != r.CheckKey) { // the container counts from the start again
			old.Ended = now
			closed, ok = append(closed, old), false
		}
		// An alert ended earlier comes back with the same remote id only after a container restore:
		// reopen it (ON CONFLICT) instead of failing on the unique key. It may be another alert then.
		res, err := tx.Exec(`INSERT INTO alerts (instance_id, remote_id, device_id, device_name, check_key, check_name, severity, message, started, ended, acked_by, acked_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
			ON CONFLICT (instance_id, remote_id) DO UPDATE SET device_id = excluded.device_id, device_name = excluded.device_name,
				check_key = excluded.check_key, check_name = excluded.check_name, started = excluded.started, severity = excluded.severity, message = excluded.message, ended = 0, acked_by = excluded.acked_by, acked_at = excluded.acked_at`,
			instanceID, a.RemoteID, a.DeviceID, a.DeviceName, a.CheckKey, a.CheckName, a.Severity, a.Message, a.Started, a.AckedBy, a.AckedAt)
		if err != nil {
			return nil, nil, err
		}
		if !ok {
			a.ID, _ = res.LastInsertId()
			opened = append(opened, a)
		} else {
			a.ID = old.ID
			if old.Severity == "warn" && a.Severity == "crit" {
				opened = append(opened, a)
			}
		}
	}
	for _, a := range open {
		if seen[a.RemoteID] {
			continue
		}
		if _, err := tx.Exec("UPDATE alerts SET ended = ? WHERE id = ?", now, a.ID); err != nil {
			return nil, nil, err
		}
		a.Ended = now
		closed = append(closed, a)
	}
	return opened, closed, tx.Commit()
}

// ActiveAlerts lists all open alerts, newest first.
func (s *Store) ActiveAlerts(ctx context.Context) ([]Alert, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT "+alertCols+" FROM alerts WHERE ended = 0 ORDER BY started DESC, id DESC")
	if err != nil {
		return nil, err
	}
	return scanAlerts(rows)
}

// AlertQuery filters Alerts.
type AlertQuery struct {
	InstanceID string
	DeviceIDs  []string // of the instance, nil = all
	CheckKey   string
	Before     int64 // id, for paging
	Limit      int   // <= 0: 100
}

// Alerts lists active and ended alerts, newest first.
func (s *Store) Alerts(ctx context.Context, q AlertQuery) ([]Alert, error) {
	if q.Limit <= 0 {
		q.Limit = 100
	}
	sqlq := "SELECT " + alertCols + " FROM alerts WHERE 1=1"
	args := []any{}
	if q.InstanceID != "" {
		sqlq += " AND instance_id = ?"
		args = append(args, q.InstanceID)
	}
	if len(q.DeviceIDs) > 0 {
		sqlq += " AND device_id IN (?" + strings.Repeat(", ?", len(q.DeviceIDs)-1) + ")"
		for _, id := range q.DeviceIDs {
			args = append(args, id)
		}
	}
	if q.CheckKey != "" {
		sqlq += " AND check_key = ?"
		args = append(args, q.CheckKey)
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
	return scanAlerts(rows)
}

// AlertStats counts the alerts that started since from, per instance.
func (s *Store) AlertStats(ctx context.Context, from time.Time) (map[string]int, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT instance_id, COUNT(*) FROM alerts WHERE started >= ? GROUP BY instance_id", from.Unix())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var id string
		var n int
		if err := rows.Scan(&id, &n); err != nil {
			return nil, err
		}
		out[id] = n
	}
	return out, rows.Err()
}
