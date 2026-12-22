package core

import (
	"context"
	"errors"
	"net"
	"net/http"
	"path/filepath"
	"regexp"
	"sync"
	"testing"
	"time"

	"pk95zentrale/internal/metrics"
	"pk95zentrale/internal/model"
	"pk95zentrale/internal/notify"
	"pk95zentrale/internal/store"
)

// blockOutside records every connection and DNS lookup instead of making it.
func blockOutside(t *testing.T) (seen func() []string) {
	t.Helper()
	var mu sync.Mutex
	var list []string
	dial := func(_ context.Context, network, addr string) (net.Conn, error) {
		mu.Lock()
		defer mu.Unlock()
		list = append(list, network+" "+addr)
		return nil, errors.New("blocked by the test")
	}
	tr, res := http.DefaultTransport, net.DefaultResolver
	http.DefaultTransport = &http.Transport{DialContext: dial}
	net.DefaultResolver = &net.Resolver{PreferGo: true, Dial: dial}
	t.Cleanup(func() { http.DefaultTransport, net.DefaultResolver = tr, res })
	return func() []string {
		mu.Lock()
		defer mu.Unlock()
		return append([]string(nil), list...)
	}
}

func newPublicDemo(t *testing.T) (*Core, *time.Time) {
	t.Helper()
	return newPublicDemoWith(t, nil)
}

func newPublicDemoWith(t *testing.T, values *metrics.DB) (*Core, *time.Time) {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "z.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	c, err := New(st, Options{Version: "test", Demo: true, PublicDemo: true, Metrics: values})
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	c.Now = func() time.Time { return now }
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	if err := c.StartDemo(ctx); err != nil {
		t.Fatal(err)
	}
	return c, &now
}

func TestPublicDemoOpensNoConnection(t *testing.T) {
	seen := blockOutside(t)
	c, now := newPublicDemo(t)
	if s := c.Settings(); !channelsOn(s.Notify) {
		t.Fatal("the sample settings should have a notification channel switched on")
	}
	for range 10 { // pulls, instances going offline, notifications
		*now = now.Add(2 * time.Minute)
		c.Tick(context.Background())
		c.pullWG.Wait()
	}
	if err := c.TestNotify(context.Background(), c.Settings().Notify); err != nil {
		t.Fatal(err)
	}
	for _, r := range c.Rows() {
		in, _ := c.Instance(r.ID)
		in.URL = "https://monitor.muster.example"
		c.Probe(context.Background(), in)
	}
	c.WaitNotify()
	if got := seen(); len(got) != 0 {
		t.Fatalf("connections: %v", got)
	}
	// The guard itself works: the real client would have been noticed.
	var v any
	_ = apiGet(context.Background(), model.Instance{URL: demoDeadURL, APIToken: "x"}, "/api/v1/summary", &v, nil)
	if len(seen()) == 0 {
		t.Fatal("blockOutside does not see connections")
	}
}

func TestDemoUsesExampleAddressesOnly(t *testing.T) {
	ok := regexp.MustCompile(`^(192\.0\.2\.\d+|198\.51\.100\.\d+|203\.0\.113\.\d+|[a-z0-9.-]+\.example)$`)
	for _, cu := range demoCustomers() {
		if !ok.MatchString(hostOf(cu.url)) {
			t.Errorf("%s: %s", cu.name, cu.url)
		}
		for _, d := range cu.devices {
			if !ok.MatchString(d.host) {
				t.Errorf("%s/%s: %s", cu.name, d.name, d.host)
			}
		}
	}
}

func TestPublicDemoLooksLivedIn(t *testing.T) {
	c, nowp := newPublicDemo(t)
	ctx, now := context.Background(), nowp.Unix()
	states := map[string]bool{}
	for _, r := range c.Rows() {
		states[r.State] = true
		in, _ := c.Instance(r.ID)
		if in.Name == demoDeadCustomer {
			continue
		}
		segs, err := c.Timeline(ctx, r.ID, now-7*86400)
		if err != nil || len(segs) < 3 || segs[0].From > now-7*86400+60 {
			t.Errorf("%s: week of history missing: %v %v", r.Name, segs, err)
		}
		if a := Availability(segs); a < 90 {
			t.Errorf("%s: availability %v", r.Name, a)
		}
		if segs[len(segs)-1].State != r.Raw {
			t.Errorf("%s: bar ends with %s, state is %s", r.Name, segs[len(segs)-1].State, r.Raw)
		}
	}
	for _, s := range []string{model.StateOffline, model.StateCrit, model.StateMaintenance} {
		if !states[s] {
			t.Errorf("no instance is %s: %v", s, states)
		}
	}
	events, err := c.St.Events(ctx, store.EventQuery{Limit: 10000})
	if err != nil || len(events) < 100 {
		t.Fatalf("%d events, %v", len(events), err)
	}
	for i, e := range events {
		if e.TS > now || (i > 0 && e.TS > events[i-1].TS) {
			t.Fatalf("event %d out of order: %+v", i, e)
		}
	}
	alerts, err := c.St.Alerts(ctx, store.AlertQuery{Limit: 10000})
	if err != nil || len(alerts) < 50 {
		t.Fatalf("%d alerts, %v", len(alerts), err)
	}
}

func TestPublicDemoShowsChecks(t *testing.T) {
	values, err := metrics.Open(filepath.Join(t.TempDir(), "m.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { values.Close() })
	c, _ := newPublicDemoWith(t, values)
	for _, d := range c.Devices() {
		v, err := c.DeviceView(context.Background(), d.InstanceID, d.ID)
		if err != nil || len(v.Parts) != 1 {
			t.Fatalf("%s: %+v %v", d.Name, v, err)
		}
		if ser, err := c.DeviceSeries(d.InstanceID, d.ID); err != nil || len(ser) == 0 {
			t.Fatalf("%s: series %v %v", d.Name, ser, err)
		}
		n := map[string]int{}
		for _, x := range v.Parts[0].Checks {
			if x.State == model.StateInfo {
				x.State = model.StateOK // the summary counts it as OK, as the container does
			}
			n[x.State]++
		}
		for k, want := range d.Checks {
			if n[k] != want {
				t.Errorf("%s: %d checks %s, summary says %d", d.Name, n[k], k, want)
			}
		}
	}
}

// The public demo sends no messages and keeps none for later, also not one it finds at the start.
func TestPublicDemoHasNoOutbox(t *testing.T) {
	c, now := newPublicDemo(t)
	sent := 0
	c.Notify = func(context.Context, notify.Settings, notify.Message) error { sent++; return errors.New("down") }
	waiting := func(when string, want int) {
		t.Helper()
		c.WaitNotify()
		l, err := store.List[outItem](c.St, kindOutbox)
		if err != nil || len(l) != want || len(c.out.items) != 0 || sent != 0 {
			t.Fatalf("%s: %d stored, %d waiting, %d sent, %v", when, len(l), len(c.out.items), sent, err)
		}
	}
	waiting("start", 0)
	c.Event("critical", "Test", "x", "", "", true)
	for range 10 { // customers going offline
		*now = now.Add(2 * time.Minute)
		c.Tick(context.Background())
		c.pullWG.Wait()
	}
	waiting("later", 0)

	if err := c.St.Put(kindOutbox, "old", outItem{ID: "old", Channels: []string{notify.ChannelMail}}); err != nil {
		t.Fatal(err)
	}
	c2, err := New(c.St, c.Opt)
	if err != nil {
		t.Fatal(err)
	}
	c2.Notify = c.Notify
	c = c2
	c.Tick(context.Background())
	c.pullWG.Wait()
	waiting("after a restart", 1)
}

// Updates to install are an information: the check says so, the device stays OK and has no alert.
func TestDemoShowsInfo(t *testing.T) {
	found := 0
	for i := range 40 {
		d := model.DeviceSummary{ID: string(rune('a' + i)), Type: "agent", State: model.StateOK, Checks: map[string]int{"ok": 20}}
		for _, k := range demoDetail(d, nil, 1_800_000_000).Checks {
			if k.State == model.StateInfo {
				found++
				if k.Name != "Updates" || k.Reason != "" || len(k.Values) == 0 {
					t.Errorf("check %+v", k)
				}
			}
		}
	}
	if found == 0 || found == 40 {
		t.Fatalf("%d of 40 devices with updates to install", found)
	}
}
