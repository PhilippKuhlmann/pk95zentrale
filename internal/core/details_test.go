package core

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"pk95zentrale/internal/metrics"
	"pk95zentrale/internal/model"
	"pk95zentrale/internal/store"
)

func TestDeviceDetails(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	in, _, errs, err := e.c.SaveInstance(model.Instance{Mode: model.ModePush, Enabled: true})
	if err != nil || len(errs) > 0 {
		t.Fatal(err, errs)
	}
	push := func(change func(s *model.Summary)) {
		t.Helper()
		s := summary("ok")
		change(&s)
		if err := e.c.Ingest(in.ID, s, ""); err != nil {
			t.Fatal(err)
		}
	}
	view := func() DeviceView {
		t.Helper()
		v, err := e.c.DeviceView(ctx, in.ID, "d1")
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	push(func(*model.Summary) {})
	if v := view(); v.Note != "old" || v.Device.Name != "srv1" || len(v.Parts) != 0 {
		t.Fatalf("container without details: %+v", v)
	}
	push(func(s *model.Summary) { s.Central = &model.CentralReport{Details: true} })
	if v := view(); v.Note != "wait" {
		t.Fatalf("asked: %+v", v)
	}
	now := e.now.Unix()
	push(func(s *model.Summary) {
		s.Details = []model.DeviceDetail{{ID: "d1", Name: "srv1", Checks: []model.CheckDetail{{Key: "cpu", Name: "CPU", State: "ok", Message: strings.Repeat("ä", 5000),
			Values: []model.Value{{Name: "cpu.usage", Unit: "%", Value: 12, Time: now - 20}}}}}, {ID: "agent", Parent: "d1", Name: "agent"}, {}}
	})
	v := view()
	if v.Note != "" || len(v.Parts) != 2 || v.Time != now || len(v.Parts[0].Checks[0].Message) > maxDetailText+3 {
		t.Fatalf("details: %+v", v)
	}
	ser, err := e.c.DeviceSeries(in.ID, "d1")
	if err != nil || len(ser) != 1 || ser[0].Last != 12 {
		t.Fatalf("series: %+v %v", ser, err)
	}
	sp, err := e.c.Sparks(in.ID, "d1")
	if n := len(sp[0].Values); err != nil || len(sp) != 1 || n != 36 || sp[0].Values[n-1] == nil || *sp[0].Values[n-1] != 12 || sp[0].Values[0] != nil {
		t.Fatalf("sparks: %+v %v", sp, err)
	}
	if h, err := e.c.History(in.ID, []int64{ser[0].ID}, now-3600, now); err != nil || len(h) != 1 || len(h[0].Points) != 1 {
		t.Fatalf("history: %+v %v", h, err)
	}
	// they are kept apart from the state of the customer
	sts, err := e.c.St.Statuses()
	if err != nil || sts[in.ID].Summary == nil || sts[in.ID].Summary.Details != nil {
		t.Fatalf("status: %+v %v", sts[in.ID], err)
	}

	if v, err := e.c.DeviceView(ctx, in.ID, "agent"); err != nil || v.Device.ID != "d1" || len(v.Parts) != 2 {
		t.Fatalf("attached agent: %+v %v", v, err)
	}
	if _, err := e.c.DeviceView(ctx, in.ID, "nope"); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("unknown device: %v", err)
	}
	if _, err := e.c.History("x", []int64{1}, 0, now); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("history of nobody: %v", err)
	}
	if err := e.c.DeleteInstance(in.ID); err != nil {
		t.Fatal(err)
	}
	if parts, _, err := e.c.Opt.Metrics.Device(in.ID, "d1"); err != nil || len(parts) != 0 {
		t.Fatalf("after deleting: %+v %v", parts, err)
	}
}

// Storing the values may wait for other customers; the alerts must not.
func TestAlertsDoNotWaitForValues(t *testing.T) {
	e := newEnv(t)
	path := filepath.Join(t.TempDir(), "values.db")
	m, err := metrics.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	e.c.Opt.Metrics = m
	in, _, _, err := e.c.SaveInstance(model.Instance{Name: "A", Mode: model.ModePush, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	s := summary("ok")
	s.Details = []model.DeviceDetail{{ID: "d1", Checks: []model.CheckDetail{{Key: "cpu", State: "ok"}}}}
	if err := e.c.Ingest(in.ID, s, ""); err != nil {
		t.Fatal(err)
	}
	if v, err := e.c.DeviceView(context.Background(), in.ID, "d1"); err != nil || len(v.Parts) != 1 {
		t.Fatalf("details of the first summary: %+v %v", v, err)
	}

	other, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	other.SetMaxOpenConns(1)
	if _, err := other.Exec("BEGIN IMMEDIATE"); err != nil {
		t.Fatal(err)
	}
	s.State, s.Alerts = "crit", []model.Alert{{ID: 1, DeviceName: "srv1", Severity: "crit", Started: e.now.Unix()}}
	done := make(chan error, 1)
	go func() { done <- e.c.Ingest(in.ID, s, "") }()
	found := false
	for end := time.Now().Add(2 * time.Second); !found && time.Now().Before(end); time.Sleep(10 * time.Millisecond) {
		list, _ := e.c.St.ActiveAlerts(context.Background())
		found = len(list) == 1
	}
	select {
	case <-done:
		t.Error("the values were not held up, so this test shows nothing")
		done <- nil
	default:
	}
	if _, err := other.Exec("ROLLBACK"); err != nil {
		t.Fatal(err)
	}
	if err := <-done; err != nil || !found {
		t.Fatalf("alert stored in time: %v, %v", found, err)
	}
}

func TestDecodeSummaryLimits(t *testing.T) {
	list := func(n int, entry string) string {
		return "[" + strings.TrimSuffix(strings.Repeat(entry+",", n), ",") + "]"
	}
	for name, x := range map[string]struct {
		body string
		want bool
	}{
		"most devices":     {`{"devices":` + list(maxTopList, "{}") + `}`, true},
		"too many devices": {`{"devices":` + list(maxTopList+1, "{}") + `}`, false},
		"too many nulls":   {`{ "details" : ` + list(maxTopList+1, " null ") + `}`, false},
		"many checks":      {`{"details":[{"checks":` + list(maxEntries-1, "{}") + `}]}`, true},
		"too many checks":  {`{"details":[{"checks":` + list(maxEntries, "{}") + `}]}`, false},
		"spread out":       {`{"details":` + list(maxTopList, `{"checks":`+list(30, "{}")+`}`) + `}`, false},
		"too deep":         {`{"x":` + strings.Repeat("[", maxNesting) + strings.Repeat("]", maxNesting) + `}`, false},
		"only text":        {`{"instance":"` + strings.Repeat(`[,\"{`, 100_000) + `"}`, true},
	} {
		var s model.Summary
		if err := DecodeSummary([]byte(x.body), &s); (err == nil) != x.want || (err != nil && !errors.Is(err, ErrTooLarge)) {
			t.Errorf("%s: %v", name, err)
		}
	}
	var s model.Summary
	for _, bad := range []string{"", "]", "}}", `{"devices":[`, `"\`, `{"a":"`} {
		if err := DecodeSummary([]byte(bad), &s); err == nil || errors.Is(err, ErrTooLarge) {
			t.Errorf("%q: %v", bad, err)
		}
	}
}
