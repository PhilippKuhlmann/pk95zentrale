package core

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"pk95zentrale/internal/model"
	"pk95zentrale/internal/notify"
	"pk95zentrale/internal/store"
)

// failing records every attempt and fails with *err.
func (e *env) failing(err *error) {
	e.c.Notify = func(ctx context.Context, s notify.Settings, m notify.Message) error {
		_ = e.rec.send(ctx, s, m)
		return *err
	}
}

func (e *env) sent() string {
	e.c.WaitNotify()
	l := e.rec.titles()
	e.rec.mu.Lock()
	e.rec.msgs = nil
	e.rec.mu.Unlock()
	for i := range l { // "Instanz nicht erreichbar" → "nicht erreichbar"
		if j := strings.LastIndex(l[i], " "); strings.HasSuffix(l[i], "erreichbar") {
			l[i] = l[i][strings.LastIndex(l[i][:j], " ")+1:]
		}
	}
	return strings.Join(l, "|")
}

func (e *env) push(t *testing.T) string {
	t.Helper()
	in, _, _, err := e.c.SaveInstance(model.Instance{Name: "A", Mode: model.ModePush, Interval: 1, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	if err := e.c.Ingest(in.ID, summary("ok"), ""); err != nil {
		t.Fatal(err)
	}
	return in.ID
}

func (e *env) stored(t *testing.T) int {
	t.Helper()
	l, err := store.List[outItem](e.c.St, kindOutbox)
	if err != nil {
		t.Fatal(err)
	}
	return len(l)
}

const gone, back = "nicht erreichbar", "wieder erreichbar"

func TestNotifyRetry(t *testing.T) {
	e := newEnv(t)
	e.push(t)
	err := errors.New("line down")
	e.failing(&err)
	e.pass(6 * time.Minute)
	if got := e.sent(); got != gone {
		t.Fatalf("first attempt: %q", got)
	}
	e.pass(30 * time.Second)
	if got := e.sent(); got != "" {
		t.Fatalf("before the pause is over: %q", got)
	}
	e.pass(31 * time.Second)
	if got := e.sent(); got != gone {
		t.Fatalf("second attempt: %q", got)
	}
	// it survives a restart and is delivered once the line works again
	err = nil
	e.restart(t)
	e.pass(5 * time.Minute)
	e.c.WaitNotify()
	if l := e.rec.titles(); len(l) != 1 || !strings.HasSuffix(l[0], gone) || e.rec.msgs[0].Details == nil || !strings.Contains(e.rec.msgs[0].Details.Note, "verspätet") {
		t.Fatalf("after the restart: %+v", e.rec.msgs)
	}
	e.sent()
	e.pass(2 * time.Hour)
	if got := e.sent(); got != "" || e.stored(t) != 0 {
		t.Fatalf("sent again: %q, %d waiting", got, e.stored(t))
	}
}

// What is over is not reported late, its end is.
func TestNotifyRetryOver(t *testing.T) {
	e := newEnv(t)
	id := e.push(t)
	err := errors.New("line down")
	e.failing(&err)
	e.pass(6 * time.Minute)
	_ = e.c.Ingest(id, summary("ok"), "")
	if got := e.sent(); got != gone+"|"+back {
		t.Fatalf("attempts: %q", got)
	}
	err = nil
	e.now = e.now.Add(time.Minute)
	_ = e.c.Ingest(id, summary("ok"), "")
	e.pass(time.Second)
	if got := e.sent(); got != back || e.stored(t) != 0 {
		t.Fatalf("later: %q, %d waiting", got, e.stored(t))
	}
}

// Only the channel that failed gets the message again; a refused recipient is no reason to send
// a mail twice.
func TestNotifyRetryChannels(t *testing.T) {
	e := newEnv(t)
	s := e.c.Settings()
	s.Notify.MailEnabled, s.Notify.SMTPHost, s.Notify.MailFrom, s.Notify.MailTo = true, "mail.example", "a@example.org", "b@example.org"
	if errs, err := e.c.SaveSettings(s); err != nil || len(errs) > 0 {
		t.Fatal(errs, err)
	}
	var got [][]string
	fail := error(&notify.ChannelError{Channel: notify.ChannelHook, Err: errors.New("503")})
	e.c.Notify = func(_ context.Context, ns notify.Settings, _ notify.Message) error {
		got = append(got, ns.Channels())
		return fail
	}
	e.c.Event("critical", "Test", "x", "", "", true)
	e.c.WaitNotify()
	e.pass(2 * time.Minute)
	if len(got) != 2 || len(got[0]) != 2 || !slices.Equal(got[1], []string{notify.ChannelHook}) {
		t.Fatalf("channels: %v", got)
	}
	got, fail = nil, &notify.ChannelError{Channel: notify.ChannelMail, Err: &notify.Rejected{To: []string{"b@example.org"}, Err: errors.New("550")}}
	e.pass(time.Hour) // the waiting one is delivered now
	got = nil
	e.c.Event("critical", "Test", "y", "", "", true)
	e.c.WaitNotify()
	e.pass(2 * time.Hour)
	if len(got) != 1 {
		t.Fatalf("mail with a refused recipient sent %d times", len(got))
	}
}

func TestNotifyGivenUp(t *testing.T) {
	e := newEnv(t)
	err := errors.New("wrong password")
	e.failing(&err)
	e.c.Event("warning", "Test", "Meldung", "", "", true)
	e.c.WaitNotify()
	for range 30 {
		e.pass(time.Hour)
	}
	if n := len(e.rec.titles()); n < 20 || n > 30 || e.stored(t) != 0 {
		t.Fatalf("%d attempts, %d waiting", n, e.stored(t))
	}
	evs, err := e.c.St.Events(context.Background(), store.EventQuery{})
	if err != nil || !slices.ContainsFunc(evs, func(ev store.Event) bool { return ev.Title == "Benachrichtigung aufgegeben" }) {
		t.Fatalf("no event: %+v %v", evs, err)
	}
}

// After an outage of the Zentrale itself every instance first gets the time to report again.
func TestNoFalseAlarmsAfterStart(t *testing.T) {
	e := newEnv(t)
	push := e.push(t)
	pull, _, _, err := e.c.SaveInstance(model.Instance{Name: "B", Mode: model.ModePull, URL: "https://b.example", APIToken: "pk95_x", Interval: 1, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	_ = e.c.Ingest(pull.ID, summary("ok"), "")
	e.now = e.now.Add(48 * time.Hour)
	e.restart(t)
	e.c.get = func(context.Context, model.Instance, string, any, *CertInfo) error {
		return errors.New("line not up yet")
	}
	pass := func(d time.Duration) {
		e.pass(d)
		e.c.pullWG.Wait()
	}
	pass(0)
	pass(2 * time.Minute)
	if got := e.sent(); got != "" {
		t.Fatalf("right after the start: %q", got)
	}
	_ = e.c.Ingest(push, summary("ok"), "")
	pass(4 * time.Minute)
	if got := e.sent(); got != gone { // only B is still away
		t.Fatalf("later: %q", got)
	}
}

// A container that was set up anew counts its alerts from the start again.
func TestAlertNumberReused(t *testing.T) {
	e := newEnv(t)
	s := e.c.Settings()
	s.Alerts.Forward = "all"
	_, _ = e.c.SaveSettings(s)
	id := e.push(t)
	a := model.Alert{ID: 1, DeviceID: "d1", DeviceName: "srv1", CheckKey: "cpu", CheckName: "CPU", Severity: "crit", Started: 100}
	b := model.Alert{ID: 1, DeviceID: "d2", DeviceName: "srv2", CheckKey: "disk", CheckName: "Disk", Severity: "crit", Started: 200}
	_ = e.c.Ingest(id, summary("crit", a), "")
	e.sent()
	err := errors.New("line down")
	e.failing(&err)
	_ = e.c.Ingest(id, summary("crit", b), "")
	e.sent()
	err = nil
	e.now = e.now.Add(time.Minute)
	_ = e.c.Ingest(id, summary("crit", b), "")
	e.pass(time.Second)
	got := strings.Split(e.sent(), "|")
	slices.Sort(got)
	if strings.Join(got, "|") != "Kritisch: srv2 · Disk|Wieder OK: srv1 · CPU" {
		t.Fatalf("notifications: %q", got)
	}
	// ended, then the number is used again
	_ = e.c.Ingest(id, summary("ok"), "")
	_ = e.c.Ingest(id, summary("crit", a), "")
	e.c.WaitNotify()
	l, err := e.c.ActiveAlerts(context.Background())
	if err != nil || len(l) != 1 || l[0].DeviceID != "d1" || l[0].CheckKey != "cpu" || l[0].Started != 100 {
		t.Fatalf("alert mixed with an older one: %+v %v", l, err)
	}
}

// Cleaning up keeps the state an instance has had for longer than the history goes back.
func TestPruneKeepsCurrentState(t *testing.T) {
	e := newEnv(t)
	e.now = time.Now()
	ctx := context.Background()
	id := e.push(t)
	day := func(n int) int64 { return e.now.AddDate(0, 0, -n).Unix() }
	other := "other"
	for _, p := range []struct {
		id    string
		ts    int64
		state string
	}{{other, day(200), "ok"}, {other, day(150), "crit"}, {other, day(120), "ok"}, {other, day(5), "warn"}} {
		if err := e.c.St.AddHistory(p.id, p.ts, p.state); err != nil {
			t.Fatal(err)
		}
	}
	if err := e.c.St.Prune(90 * 24 * time.Hour); err != nil {
		t.Fatal(err)
	}
	if pts, err := e.c.St.History(ctx, other, 0); err != nil || len(pts) != 2 || pts[0].TS != day(120) || pts[1].State != "warn" {
		t.Fatalf("history %+v %v", pts, err)
	}

	// an instance that lost it to an earlier version gets it back at the start
	lost, _ := e.c.Status(id)
	if err := e.c.St.DeleteInstanceData(id); err != nil {
		t.Fatal(err)
	}
	if err := e.c.St.SaveStatus(lost); err != nil {
		t.Fatal(err)
	}
	e.now = e.now.Add(time.Hour)
	e.restart(t)
	segs, err := e.c.Timeline(ctx, id, e.now.Add(-30*time.Minute).Unix())
	if err != nil || len(segs) != 1 || Availability(segs) != 100 {
		t.Fatalf("timeline %+v %v", segs, err)
	}
}
