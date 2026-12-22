package store

import (
	"path/filepath"
	"testing"

	"pk95zentrale/internal/model"
)

// After a restore a container gives numbers it has used before to other alerts.
func TestSyncAlertsReusedID(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "z.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	sync := func(now int64, a ...model.Alert) {
		t.Helper()
		if _, _, err := s.SyncAlerts("k", a, now); err != nil {
			t.Fatal(err)
		}
	}
	sync(100, model.Alert{ID: 7, DeviceID: "d1", DeviceName: "srv", CheckKey: "cpu", CheckName: "CPU", Severity: "warn", Started: 90})
	sync(200)
	sync(300, model.Alert{ID: 7, DeviceID: "d2", DeviceName: "drucker", CheckKey: "toner", CheckName: "Toner", Severity: "crit", Started: 290})
	list, err := s.Alerts(t.Context(), AlertQuery{InstanceID: "k", DeviceIDs: []string{"d1", "d2"}})
	if err != nil || len(list) != 1 {
		t.Fatalf("%+v %v", list, err)
	}
	if a := list[0]; a.DeviceID != "d2" || a.CheckKey != "toner" || a.CheckName != "Toner" || a.Started != 290 || a.Ended != 0 {
		t.Fatalf("%+v", a)
	}
	for _, q := range []AlertQuery{{DeviceIDs: []string{"d1"}}, {DeviceIDs: []string{"d2"}, CheckKey: "cpu"}} {
		if list, err := s.Alerts(t.Context(), q); err != nil || len(list) != 0 {
			t.Fatalf("%+v: %+v %v", q, list, err)
		}
	}
}
