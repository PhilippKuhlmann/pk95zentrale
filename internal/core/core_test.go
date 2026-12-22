package core

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"pk95zentrale/internal/metrics"
	"pk95zentrale/internal/model"
	"pk95zentrale/internal/notify"
	"pk95zentrale/internal/store"
)

type recorder struct {
	mu   sync.Mutex
	msgs []notify.Message
}

func (r *recorder) send(_ context.Context, _ notify.Settings, m notify.Message) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.msgs = append(r.msgs, m)
	return nil
}

func (r *recorder) titles() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []string
	for _, m := range r.msgs {
		out = append(out, m.Title)
	}
	return out
}

type env struct {
	c   *Core
	rec *recorder
	now time.Time
}

func newEnv(t *testing.T) *env {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "z.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	values, err := metrics.Open(filepath.Join(t.TempDir(), "m.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { values.Close() })
	c, err := New(st, Options{Version: "test", DataDir: t.TempDir(), Metrics: values})
	if err != nil {
		t.Fatal(err)
	}
	e := &env{c: c, rec: &recorder{}, now: time.Unix(1_800_000_000, 0)}
	c.Now = func() time.Time { return e.now }
	c.Notify = e.rec.send
	s := c.Settings()
	s.Notify.HookEnabled, s.Notify.HookURL, s.Notify.MinSeverity = true, "https://ntfy.example/x", "info"
	if errs, err := c.SaveSettings(s); err != nil || len(errs) > 0 {
		t.Fatal(err, errs)
	}
	return e
}

func summary(state string, alerts ...model.Alert) model.Summary {
	return model.Summary{Instance: "Kunde A", Version: "1.0.0", URL: "https://a.example:8443", State: state,
		Counts: map[string]int{"ok": 1}, Devices: []model.DeviceSummary{{ID: "d1", Name: "srv1", Enabled: true, State: state}}, Alerts: alerts}
}

func TestPushInstanceTokenAndName(t *testing.T) {
	e := newEnv(t)
	in, plain, errs, err := e.c.SaveInstance(model.Instance{Mode: model.ModePush, Enabled: true})
	if err != nil || len(errs) > 0 {
		t.Fatal(err, errs)
	}
	if !strings.HasPrefix(plain, PushTokenPrefix) || in.Interval != 5 {
		t.Fatalf("token %q interval %d", plain, in.Interval)
	}
	got, err := e.c.PushInstance(plain)
	if err != nil || got.ID != in.ID {
		t.Fatalf("lookup: %v %v", got.ID, err)
	}
	if _, err := e.c.PushInstance(plain + "x"); err == nil {
		t.Fatal("wrong token accepted")
	}
	if err := e.c.Ingest(in.ID, summary("ok"), "10.0.0.1"); err != nil {
		t.Fatal(err)
	}
	r, _ := e.c.Row(in.ID)
	if r.Name != "Kunde A" || r.State != model.StateOK || r.Devices != 1 {
		t.Fatalf("row %+v", r)
	}
	// rotating invalidates the old token
	plain2, err := e.c.RotateToken(in.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := e.c.PushInstance(plain); err == nil {
		t.Fatal("old token still valid")
	}
	if _, err := e.c.PushInstance(plain2); err != nil {
		t.Fatal(err)
	}
}

func TestOfflineAndBack(t *testing.T) {
	e := newEnv(t)
	in, _, _, _ := e.c.SaveInstance(model.Instance{Name: "A", Mode: model.ModePush, Interval: 5, Enabled: true})
	_ = e.c.Ingest(in.ID, summary("ok"), "")
	e.now = e.now.Add(14 * time.Minute)
	e.c.Tick(context.Background())
	if r, _ := e.c.Row(in.ID); r.State != model.StateOK {
		t.Fatalf("offline too early: %s", r.State)
	}
	e.now = e.now.Add(2 * time.Minute)
	e.c.Tick(context.Background())
	e.c.WaitNotify()
	if r, _ := e.c.Row(in.ID); r.State != model.StateOffline {
		t.Fatalf("want offline, got %s", r.State)
	}
	e.now = e.now.Add(4 * time.Minute)
	_ = e.c.Ingest(in.ID, summary("warn"), "")
	e.c.WaitNotify()
	e.now = e.now.Add(time.Minute)
	if r, _ := e.c.Row(in.ID); r.State != model.StateWarn {
		t.Fatalf("want warn, got %s", r.State)
	}
	got := strings.Join(e.rec.titles(), "|")
	if got != "Kunde nicht erreichbar|Kunde wieder erreichbar" {
		t.Fatalf("notifications: %s", got)
	}
	segs, err := e.c.Timeline(context.Background(), in.ID, e.now.Add(-time.Hour).Unix())
	if err != nil || len(segs) != 3 || segs[1].State != model.StateOffline {
		t.Fatalf("timeline %+v %v", segs, err)
	}
	if a := Availability(segs); a <= 0 || a >= 100 {
		t.Fatalf("availability %v", a)
	}
}

func TestOfflineQuietInMaintenance(t *testing.T) {
	e := newEnv(t)
	in, _, _, _ := e.c.SaveInstance(model.Instance{Name: "A", Mode: model.ModePush, Interval: 1, Enabled: true})
	_ = e.c.Ingest(in.ID, summary("ok"), "")
	_ = e.c.SetMaintenance(in.ID, e.now.Add(time.Hour).Unix())
	e.now = e.now.Add(10 * time.Minute)
	e.c.Tick(context.Background())
	e.c.WaitNotify()
	if n := len(e.rec.titles()); n != 0 {
		t.Fatalf("notified in maintenance: %v", e.rec.titles())
	}
	if r, _ := e.c.Row(in.ID); r.State != model.StateMaintenance || r.Raw != model.StateOffline {
		t.Fatalf("row %s/%s", r.State, r.Raw)
	}
}

// An outage that begins in a maintenance window is reported when the window ends and the
// instance is still away.
func TestOfflineReportedAfterMaintenance(t *testing.T) {
	const alert = "Kunde nicht erreichbar"
	for _, tc := range []struct {
		name string
		do   func(e *env, id string) // from ten minutes into the window on, the instance offline
		want string
	}{
		{"window over", func(e *env, id string) { e.pass(51 * time.Minute) }, alert},
		{"reported once, then back", func(e *env, id string) {
			e.pass(51 * time.Minute)
			e.pass(time.Hour)
			_ = e.c.Ingest(id, summary("ok"), "")
		}, alert + "|Kunde wieder erreichbar"},
		{"ended by hand", func(e *env, id string) { _ = e.c.SetMaintenance(id, 0); e.pass(0) }, alert},
		{"extended", func(e *env, id string) {
			_ = e.c.SetMaintenance(id, e.now.Add(2*time.Hour).Unix())
			e.pass(time.Hour)
		}, ""},
		{"back in the window", func(e *env, id string) {
			_ = e.c.Ingest(id, summary("ok"), "")
			_ = e.c.SetMaintenance(id, 0)
			e.pass(0)
		}, ""},
		{"back before the next check", func(e *env, id string) {
			e.now = e.now.Add(51 * time.Minute)
			_ = e.c.Ingest(id, summary("ok"), "")
			e.pass(0)
		}, ""},
		{"no alerts wanted", func(e *env, id string) {
			s := e.c.Settings()
			s.Alerts.Offline = false
			_, _ = e.c.SaveSettings(s)
			e.pass(51 * time.Minute)
		}, ""},
		{"restart in the window", func(e *env, id string) { e.restart(t); e.pass(51 * time.Minute) }, alert},
		{"restart after the window", func(e *env, id string) {
			e.now = e.now.Add(2 * time.Hour)
			e.restart(t)
			e.pass(0) // it may have come back meanwhile: first it gets the time to say so
			if l := e.rec.titles(); len(l) != 0 {
				t.Errorf("right after the restart: %v", l)
			}
			e.pass(6 * time.Minute)
		}, alert},
		{"back while the Zentrale was off", func(e *env, id string) {
			e.now = e.now.Add(2 * time.Hour)
			e.restart(t)
			e.pass(0)
			_ = e.c.Ingest(id, summary("ok"), "")
			e.pass(time.Minute)
		}, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e := newEnv(t)
			in, _, _, _ := e.c.SaveInstance(model.Instance{Name: "A", Mode: model.ModePush, Interval: 1, Enabled: true})
			_ = e.c.Ingest(in.ID, summary("ok"), "")
			since := time.Unix(e.now.Unix(), 0).Format("02.01.2006 15:04")
			_ = e.c.SetMaintenance(in.ID, e.now.Add(time.Hour).Unix())
			e.pass(10 * time.Minute)
			tc.do(e, in.ID)
			e.c.WaitNotify()
			if got := strings.Join(e.rec.titles(), "|"); got != tc.want {
				t.Fatalf("notified %q, want %q", got, tc.want)
			}
			if tc.want != "" && !strings.Contains(e.rec.msgs[0].Body, since) {
				t.Errorf("without the start of the outage (%s): %s", since, e.rec.msgs[0].Body)
			}
		})
	}
}

// What was reported before the window is not reported again after it.
func TestOfflineBeforeMaintenanceReportedOnce(t *testing.T) {
	e := newEnv(t)
	in, _, _, _ := e.c.SaveInstance(model.Instance{Name: "A", Mode: model.ModePush, Interval: 1, Enabled: true})
	_ = e.c.Ingest(in.ID, summary("ok"), "")
	e.pass(10 * time.Minute)
	_ = e.c.SetMaintenance(in.ID, e.now.Add(time.Hour).Unix())
	e.pass(2 * time.Hour)
	if got := strings.Join(e.rec.titles(), "|"); got != "Kunde nicht erreichbar" {
		t.Fatalf("notifications: %s", got)
	}
}

// pass lets time go by and runs the check.
func (e *env) pass(d time.Duration) {
	e.now = e.now.Add(d)
	e.c.Tick(context.Background())
	e.c.WaitNotify()
}

// restart starts the core again on the same database.
func (e *env) restart(t *testing.T) {
	t.Helper()
	c, err := New(e.c.St, e.c.Opt)
	if err != nil {
		t.Fatal(err)
	}
	c.Now, c.Notify, c.Started = e.c.Now, e.c.Notify, e.now.Unix()
	e.c = c
}

func TestAlertMirrorAndForward(t *testing.T) {
	e := newEnv(t)
	s := e.c.Settings()
	s.Alerts.Forward = "crit"
	_, _ = e.c.SaveSettings(s)
	in, _, _, _ := e.c.SaveInstance(model.Instance{Name: "A", Mode: model.ModePush, Enabled: true})
	a1 := model.Alert{ID: 1, DeviceName: "srv1", CheckName: "CPU", Severity: "warn", Started: 100}
	// the first summary only records (no flood of notifications for old alerts)
	_ = e.c.Ingest(in.ID, summary("warn", a1), "")
	e.c.WaitNotify()
	if n := len(e.rec.titles()); n != 0 {
		t.Fatalf("first summary notified: %v", e.rec.titles())
	}
	a2 := model.Alert{ID: 2, DeviceName: "srv1", CheckName: "Disk", Severity: "crit", Started: 200}
	_ = e.c.Ingest(in.ID, summary("crit", a1, a2), "")
	_ = e.c.Ingest(in.ID, summary("ok"), "")
	e.c.WaitNotify()
	got := strings.Join(e.rec.titles(), "|")
	if got != "Kritisch: srv1 · Disk|Wieder OK: srv1 · Disk" {
		t.Fatalf("notifications: %s", got)
	}
	active, _ := e.c.ActiveAlerts(context.Background())
	if len(active) != 0 {
		t.Fatalf("active %d", len(active))
	}
	all, _ := e.c.St.Alerts(context.Background(), store.AlertQuery{})
	if len(all) != 2 || all[0].Ended == 0 {
		t.Fatalf("history %+v", all)
	}
}

func TestPullWithPinnedCertificate(t *testing.T) {
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer pk95_test" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch r.URL.Path {
		case "/api/v1/summary":
			_ = json.NewEncoder(w).Encode(summary("crit"))
		case "/api/v1/devices/d1":
			fmt.Fprint(w, `{"device":{"id":"d1"},"checks":[{"key":"cpu","name":"CPU","state":"crit","msg":"x","reason":"97 % ≥ 90 %","metrics":[{"n":"cpu.usage","v":97,"u":"%"}]}]}`)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()
	sum := sha256.Sum256(srv.Certificate().Raw)
	fp := NormalizeFingerprint(fmt.Sprintf("%x", sum))

	e := newEnv(t)
	// without a pin the self-signed certificate is refused, but the probe shows it
	res := e.c.Probe(context.Background(), model.Instance{URL: srv.URL, APIToken: "pk95_test"})
	if res.OK || res.Cert == nil || res.Cert.Fingerprint != fp || res.Cert.Trusted {
		t.Fatalf("probe without pin: %+v", res)
	}
	res = e.c.Probe(context.Background(), model.Instance{URL: srv.URL, APIToken: "pk95_test", Fingerprint: strings.ToLower(strings.ReplaceAll(fp, ":", ""))})
	if !res.OK || res.Devices != 1 || res.Instance != "Kunde A" {
		t.Fatalf("probe with pin: %+v", res)
	}
	res = e.c.Probe(context.Background(), model.Instance{URL: srv.URL, APIToken: "pk95_wrong", Fingerprint: fp})
	if res.OK || !strings.Contains(res.Error, "401") {
		t.Fatalf("wrong token: %+v", res)
	}

	in, _, errs, err := e.c.SaveInstance(model.Instance{Mode: model.ModePull, URL: srv.URL, APIToken: "pk95_test", Fingerprint: fp, Enabled: true})
	if err != nil || len(errs) > 0 {
		t.Fatal(err, errs)
	}
	if err := e.c.PullNow(context.Background(), in.ID); err != nil {
		t.Fatal(err)
	}
	if r, _ := e.c.Row(in.ID); r.State != model.StateCrit || r.Devices != 1 {
		t.Fatalf("row %+v", r)
	}
	v, err := e.c.DeviceView(context.Background(), in.ID, "d1") // an older container without details
	if err != nil || len(v.Parts) != 1 || len(v.Parts[0].Checks) != 1 {
		t.Fatalf("remote device %+v %v", v, err)
	}
	if k := v.Parts[0].Checks[0]; k.Name != "CPU" || k.Reason != "97 % ≥ 90 %" || k.Message != "x" || len(k.Values) != 1 || k.Values[0].Value != 97 {
		t.Fatalf("remote check %+v", k)
	}

	// a different certificate (pin mismatch) makes a never-seen pull instance offline
	in2, _, _, _ := e.c.SaveInstance(model.Instance{Mode: model.ModePull, URL: srv.URL, APIToken: "pk95_test", Fingerprint: strings.Repeat("AB", 32), Enabled: true})
	if err := e.c.PullNow(context.Background(), in2.ID); err == nil || !strings.Contains(err.Error(), "Fingerabdruck") {
		t.Fatalf("pin mismatch: %v", err)
	}
	if r, _ := e.c.Row(in2.ID); r.State != model.StateOffline || r.Error == "" {
		t.Fatalf("row %+v", r)
	}
}

func TestSaveInstanceValidation(t *testing.T) {
	e := newEnv(t)
	_, _, errs, _ := e.c.SaveInstance(model.Instance{Mode: model.ModePull, URL: "ftp://x", APIToken: "abc", Fingerprint: "zz"})
	for _, k := range []string{"url", "api_token", "fingerprint"} {
		if errs[k] == "" {
			t.Errorf("no error for %s: %v", k, errs)
		}
	}
	_, _, errs, _ = e.c.SaveInstance(model.Instance{Mode: "x", Interval: 99})
	if errs["mode"] == "" || errs["interval"] == "" {
		t.Errorf("errs %v", errs)
	}
	// editing keeps the stored API token when the form sends none
	in, _, errs, err := e.c.SaveInstance(model.Instance{Mode: model.ModePull, URL: "https://x.example", APIToken: "pk95_a", Enabled: true})
	if err != nil || len(errs) > 0 {
		t.Fatal(err, errs)
	}
	in.APIToken, in.Name = "", "Neu"
	in2, _, errs, err := e.c.SaveInstance(in)
	if err != nil || len(errs) > 0 || in2.APIToken != "pk95_a" || in2.Name != "Neu" {
		t.Fatalf("%+v %v %v", in2, errs, err)
	}
}

func TestNormalizeFingerprint(t *testing.T) {
	h := strings.Repeat("ab", 32)
	want := strings.TrimSuffix(strings.Repeat("AB:", 32), ":")
	for _, in := range []string{h, strings.ToUpper(h), want, "SHA256 Fingerprint=" + want} {
		if got := NormalizeFingerprint(in); got != want {
			t.Errorf("%q → %q", in, got)
		}
	}
	if NormalizeFingerprint("abc") != "" {
		t.Error("short accepted")
	}
}

func TestDemoStarts(t *testing.T) {
	e := newEnv(t)
	e.c.Now = time.Now
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if err := e.c.StartDemo(ctx); err != nil {
		t.Fatal(err)
	}
	ov, err := e.c.Overview(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(ov.Instances) < 8 || ov.Devices["ok"] == 0 || len(ov.Alerts) == 0 {
		t.Fatalf("overview: %d instances, devices %v, %d alerts", len(ov.Instances), ov.Devices, len(ov.Alerts))
	}
}

// After a restart or a restored backup every customer first gets the time to report again.
func TestNoOfflineStormAfterStart(t *testing.T) {
	e := newEnv(t)
	in, _, _, err := e.c.SaveInstance(model.Instance{Name: "Kunde A", Mode: model.ModePush, Interval: 1, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	if err := e.c.Ingest(in.ID, summary("ok"), "192.0.2.1"); err != nil {
		t.Fatal(err)
	}
	e.now = e.now.Add(48 * time.Hour) // the Zentrale was off
	e.c.Started = e.now.Unix()
	state := func() string {
		e.c.Tick(context.Background())
		st, _ := e.c.Status(in.ID)
		return st.State
	}
	if s := state(); s != model.StateOK {
		t.Errorf("right after the start: %s", s)
	}
	e.now = e.now.Add(6 * time.Minute)
	if s := state(); s != model.StateOffline {
		t.Errorf("still silent: %s", s)
	}
}
