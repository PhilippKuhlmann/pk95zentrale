package core

import (
	"context"
	"errors"
	"strings"
	"testing"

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
