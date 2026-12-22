package core

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"pk95zentrale/internal/model"
	"pk95zentrale/internal/store"
)

func fl(v float64) *float64 { return &v }

// secretCustomer is a customer whose name hides everywhere a container can put it.
func secretCustomer(t *testing.T, e *env) model.Instance {
	t.Helper()
	in, _, errs, err := e.c.SaveInstance(model.Instance{Name: "Geheim GmbH", Group: "Kunden/Geheim GmbH", Mode: model.ModePush, Enabled: true, Notes: "geheim"})
	if err != nil || len(errs) > 0 {
		t.Fatal(err, errs)
	}
	s := model.Summary{Instance: "Geheim Monitoring", URL: "https://geheim.example", State: "crit", Counts: map[string]int{"crit": 1, "ok": 1},
		Devices: []model.DeviceSummary{
			{ID: "b", Name: "geheim-dc01", Type: "agent", Group: "Geheim", Host: "dc01.geheim.example", Enabled: true, State: "crit", Message: "C: auf geheim-dc01 voll", CPU: fl(99), Checks: map[string]int{"crit": 1}},
			{ID: "a", Name: "geheim-dc02", Type: "agent", Enabled: true, State: "ok", CPU: fl(10), Checks: map[string]int{"ok": 3}},
		},
		Alerts: []model.Alert{
			{ID: 1, DeviceID: "b", DeviceName: "geheim-dc01", CheckKey: "disk:C:", CheckName: "Festplatte geheim", Severity: "crit", Message: "geheim voll", Started: e.now.Unix() - 60},
			{ID: 2, DeviceID: "b", DeviceName: "geheim-dc01", CheckKey: "geheim:x", CheckName: "geheim", Severity: "warn", Message: "geheim", Started: e.now.Unix() - 50},
			// titles of events that look like the ones about the connection
			{ID: 3, DeviceID: "b", DeviceName: "geheim-dc01", CheckKey: "ev:1", CheckName: "Netzlaufwerk nicht erreichbar", Severity: "warn", Message: "geheim", Started: e.now.Unix() - 40},
			{ID: 4, DeviceID: "b", DeviceName: "geheim-dc01", CheckKey: "ev:2", CheckName: "Server wieder erreichbar", Severity: "crit", Message: "geheim", Started: e.now.Unix() - 30},
		}}
	first := s
	first.Alerts = nil
	solved := s
	solved.Alerts = s.Alerts[:2]
	for _, x := range []model.Summary{first, s, solved} { // the second one writes the events of the alerts
		if err := e.c.Ingest(in.ID, x, "10.0.0.1"); err != nil {
			t.Fatal(err)
		}
	}
	return in
}

// allTiles has every kind with every measure and everything switched on.
func allTiles() []Tile {
	var out []Tile
	for _, k := range tileKinds {
		m := tileMeasures[k]
		if m == nil {
			m = []string{""}
		}
		for _, x := range m {
			out = append(out, Tile{Kind: k, Measure: x, Show: tileShows[k], Title: "Kachel Geheim GmbH", Text: "Hallo geheim, hallo GEHEIM GMBH", Y: len(out) * 2, W: 24, H: 2})
		}
	}
	return out
}

func TestAnonymousBoardNamesNobody(t *testing.T) {
	e := newEnv(t)
	secretCustomer(t, e)
	b, errs, err := e.c.SaveBoard(Board{Name: "Leitstand Geheim", Anonymous: true, Tiles: allTiles()})
	if err != nil || len(errs) > 0 {
		t.Fatal(err, errs)
	}
	data, err := e.c.BoardData(context.Background(), b)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(map[string]any{"data": data, "board": e.c.PublicBoard(b)})
	if s := string(raw); strings.Contains(strings.ToLower(s), "geheim") || strings.Contains(s, "dc01") {
		t.Fatalf("name on an anonymous board: %s", s)
	}
	for _, want := range []string{"Kunde 1", "Server 2 · Festplatte", "Server 2 · Check", "Kritischer Alarm"} {
		if !strings.Contains(string(raw), want) {
			t.Errorf("%q missing: %s", want, raw)
		}
	}
	// the same board with names
	b.Anonymous = false
	data, _ = e.c.BoardData(context.Background(), b)
	raw, _ = json.Marshal(map[string]any{"data": data, "board": e.c.PublicBoard(b)})
	for _, want := range []string{"Geheim GmbH", "geheim-dc01", "Leitstand Geheim"} {
		if !strings.Contains(string(raw), want) {
			t.Errorf("%q missing with names", want)
		}
	}
}

func TestAnonymousNumberStaysAndAliasWins(t *testing.T) {
	e := newEnv(t)
	a, _, _, _ := e.c.SaveInstance(model.Instance{Name: "Zeta", Mode: model.ModePush, Enabled: true})
	b, _, _, _ := e.c.SaveInstance(model.Instance{Name: "Alpha", Mode: model.ModePush, Enabled: true})
	if a.Number != 1 || b.Number != 2 {
		t.Fatalf("numbers %d %d", a.Number, b.Number)
	}
	if err := e.c.DeleteInstance(a.ID); err != nil {
		t.Fatal(err)
	}
	d, _, _, _ := e.c.SaveInstance(model.Instance{Name: "Neu", Alias: "Nordstern", Mode: model.ModePush, Enabled: true})
	b.Name, b.Number = "Umbenannt", 0
	b, _, _, _ = e.c.SaveInstance(b)
	if anonName(b) != "Kunde 2" || anonName(d) != "Nordstern" || d.Number != 3 {
		t.Fatalf("%q %q %d", anonName(b), anonName(d), d.Number)
	}
	// instances from before there were numbers get one at the start
	b.Number = 0
	_ = e.c.St.Put(kindInstance, b.ID, b)
	c, err := New(e.c.St, Options{})
	if err != nil {
		t.Fatal(err)
	}
	if in, _ := c.Instance(b.ID); in.Number != 4 {
		t.Fatalf("number after start: %d", in.Number)
	}
}

func TestBoardScope(t *testing.T) {
	e := newEnv(t)
	mk := func(name, group string) string {
		in, _, _, err := e.c.SaveInstance(model.Instance{Name: name, Group: group, Mode: model.ModePush, Enabled: true})
		if err != nil {
			t.Fatal(err)
		}
		_ = e.c.Ingest(in.ID, summary("warn", model.Alert{ID: 1, DeviceName: "x", Severity: "warn", Started: e.now.Unix()}), "")
		return in.ID
	}
	a := mk("A", "Kunden/Nord")
	mk("B", "Kunden/Nordost")
	mk("C", "Kunden/Nord/Küste")
	for _, x := range []struct {
		b    Board
		want string
	}{
		{Board{}, "A B C"},
		{Board{Scope: ScopeFolders, Folders: []string{"Kunden/Nord"}}, "A C"},
		{Board{Scope: ScopeInstances, Instances: []string{a, "gibtsnicht"}}, "A"},
	} {
		x.b.Name = "x"
		x.b.Tiles = []Tile{{ID: "p", Kind: TileProblems, Show: []string{"warn"}}, {ID: "c", Kind: TileCustomers, Sort: "name", Y: 20}}
		b, errs, err := e.c.SaveBoard(x.b)
		if err != nil || len(errs) > 0 {
			t.Fatal(err, errs)
		}
		data, err := e.c.BoardData(context.Background(), b)
		if err != nil {
			t.Fatal(err)
		}
		for id, d := range data {
			var names []string
			for _, it := range d.Items {
				names = append(names, it.Name)
			}
			slices.Sort(names)
			if got := strings.Join(names, " "); got != x.want {
				t.Errorf("%s %s: %s, want %s", b.Scope, id, got, x.want)
			}
		}
		_, warn, _ := e.c.BoardAlarms(context.Background(), []Board{b, b})
		if n := len(strings.Fields(x.want)); warn != n {
			t.Errorf("%s: %d warnings, want %d", b.Scope, warn, n)
		}
	}
	if _, errs, _ := e.c.SaveBoard(Board{Name: "x", Scope: ScopeInstances, Instances: []string{"weg"}}); errs["instances"] == "" {
		t.Error("board without a customer accepted")
	}
}

func TestBoardSaving(t *testing.T) {
	e := newEnv(t)
	for name := range boardTemplates {
		b, errs, err := e.c.SaveBoard(Board{Name: name, Tiles: TemplateTiles(name)})
		if err != nil || len(errs) > 0 {
			t.Fatalf("%s: %v %v", name, err, errs)
		}
		for i, x := range b.Tiles { // nothing overlaps, so nothing was moved
			if o := boardTemplates[name][i]; x.X != o.X || x.Y != o.Y || x.W != o.W || x.H != o.H {
				t.Errorf("%s: tile %d moved: %+v", name, i, x)
			}
		}
		if _, err := e.c.BoardData(context.Background(), b); err != nil {
			t.Errorf("%s: %v", name, err)
		}
		old := b
		if b, _, err = e.c.SaveBoard(b); err != nil || b.Rev != 2 {
			t.Fatalf("%s: rev %d %v", name, b.Rev, err)
		}
		if _, _, err = e.c.SaveBoard(old); !errors.Is(err, ErrBoardChanged) {
			t.Errorf("%s: old revision: %v", name, err)
		}
	}
	_, errs, _ := e.c.SaveBoard(Board{Name: " ", Tiles: []Tile{{Kind: "x"}, {Kind: TileText}, {Kind: TileProblems, Show: []string{"acked"}}, {Kind: TileNumber, Measure: "nix"}}})
	for _, k := range []string{"name", "tiles.0.kind", "tiles.1.text", "tiles.2.show", "tiles.3.measure"} {
		if errs[k] == "" {
			t.Errorf("no error for %s: %v", k, errs)
		}
	}
}

func TestColumnsCountEveryAlertOnce(t *testing.T) {
	e := newEnv(t)
	in, _, _, _ := e.c.SaveInstance(model.Instance{Name: "A", Mode: model.ModePush, Enabled: true})
	day := int64(86400)
	_ = e.c.Ingest(in.ID, summary("ok"), "")
	_ = e.c.Ingest(in.ID, summary("crit", model.Alert{ID: 1, Severity: "crit", Started: e.now.Unix() - 1}, model.Alert{ID: 2, Severity: "warn", Started: e.now.Unix() - 3*day},
		model.Alert{ID: 3, Severity: "warn", Started: e.now.Unix() - 40*day}), "")
	b := Board{Name: "x", Tiles: []Tile{{ID: "w", Kind: TileColumn, Range: "7d"}, {ID: "h", Kind: TileColumn, Range: "24h", Y: 20}}}
	data, err := e.c.BoardData(context.Background(), b)
	if err != nil {
		t.Fatal(err)
	}
	for id, want := range map[string][3]int{"w": {7, 1, 1}, "h": {24, 0, 1}} {
		warn, crit := 0, 0
		for _, x := range data[id].Buckets {
			warn, crit = warn+x.Warn, crit+x.Crit
		}
		if got := [3]int{len(data[id].Buckets), warn, crit}; got != want {
			t.Errorf("%s: %v, want %v", id, got, want)
		}
	}
}

func TestThresholdsForACustomer(t *testing.T) {
	e := newEnv(t)
	s := e.c.Settings()
	s.Thresholds = []model.Threshold{{Metric: "disk.usage", Warn: fl(80), Crit: fl(90)}, {Metric: "cpu.usage", Warn: fl(70)}}
	if errs, err := e.c.SaveSettings(s); err != nil || len(errs) > 0 {
		t.Fatal(err, errs)
	}
	in, _, _, _ := e.c.SaveInstance(model.Instance{Name: "A", Mode: model.ModePush, Enabled: true})
	state := func() string { r, _ := e.c.Row(in.ID); return r.Thresholds.State }
	report := func(rep *model.CentralReport) {
		x := summary("ok")
		x.Central = rep
		if err := e.c.Ingest(in.ID, x, ""); err != nil {
			t.Fatal(err)
		}
	}
	if s := state(); s != PolicyWaiting {
		t.Errorf("before the first summary: %s", s)
	}
	report(nil)
	if s := state(); s != PolicyOld {
		t.Errorf("old container: %s", s)
	}
	report(&model.CentralReport{Accept: true})
	if s := state(); s != PolicyPending {
		t.Errorf("not handed over: %s", s)
	}
	p, _ := e.c.PolicyFor(in.ID)
	report(&model.CentralReport{Accept: true, Rev: p.Rev})
	if s := state(); s != PolicyActive || len(p.List) != 2 {
		t.Errorf("handed over: %s %v", s, p.List)
	}
	// a value of its own replaces the one for all, the others stay
	if errs, err := e.c.SaveInstanceThresholds(in.ID, []model.Threshold{{Metric: "disk.usage", Warn: fl(95)}}, false); err != nil || len(errs) > 0 {
		t.Fatal(err, errs)
	}
	p2, _ := e.c.PolicyFor(in.ID)
	if p2.Rev == p.Rev || len(p2.List) != 2 || *p2.List[1].Warn != 95 || p2.List[0].Metric != "cpu.usage" || state() != PolicyPending {
		t.Errorf("own value: %+v %s", p2, state())
	}
	// editing the customer keeps them
	in.Notes, in.Thresholds = "x", nil
	if _, _, errs, err := e.c.SaveInstance(in); err != nil || len(errs) > 0 {
		t.Fatal(err, errs)
	}
	if p3, _ := e.c.PolicyFor(in.ID); p3.Rev != p2.Rev {
		t.Error("editing the customer dropped its thresholds")
	}
	// switched off: the container gets an empty list and is done when it has it
	_, _ = e.c.SaveInstanceThresholds(in.ID, nil, true)
	report(&model.CentralReport{Accept: true, Rev: p2.Rev})
	if s := state(); s != PolicyPending {
		t.Errorf("switched off, still in use: %s", s)
	}
	off, _ := e.c.PolicyFor(in.ID)
	report(&model.CentralReport{Accept: true, Rev: off.Rev})
	if s := state(); s != PolicyOff || len(off.List) != 0 {
		t.Errorf("switched off: %s %v", s, off.List)
	}
	errs, _ := e.c.SaveInstanceThresholds(in.ID, []model.Threshold{{Metric: "Bad"}, {Metric: "a.b", Warn: fl(5), Crit: fl(1)}, {Metric: "a.b", Warn: fl(1)}}, false)
	for _, k := range []string{"thresholds.0.metric", "thresholds.1.crit", "thresholds.2.metric"} {
		if errs[k] == "" {
			t.Errorf("no error for %s: %v", k, errs)
		}
	}
}

func TestHeldAlertsWait(t *testing.T) {
	e := newEnv(t)
	in, _, _, _ := e.c.SaveInstance(model.Instance{Name: "A", Mode: model.ModePush, Enabled: true})
	_ = e.c.Ingest(in.ID, summary("ok"), "")
	a := model.Alert{ID: 7, Severity: "crit", Held: true, Started: 1}
	_ = e.c.Ingest(in.ID, summary("crit", a), "")
	if list, _ := e.c.St.ActiveAlerts(context.Background()); len(list) != 0 {
		t.Fatalf("held alert taken over: %+v", list)
	}
	a.Held = false
	_ = e.c.Ingest(in.ID, summary("crit", a), "")
	if list, _ := e.c.St.ActiveAlerts(context.Background()); len(list) != 1 {
		t.Fatalf("alert missing after the wait: %+v", list)
	}
}

func TestStats(t *testing.T) {
	e := newEnv(t)
	in, _, _, _ := e.c.SaveInstance(model.Instance{Name: "A", Mode: model.ModePush, Interval: 1, Enabled: true})
	_ = e.c.Ingest(in.ID, summary("ok", model.Alert{ID: 1, Severity: "warn", Started: e.now.Unix()}), "")
	e.now = e.now.Add(10 * time.Minute)
	e.c.Tick(context.Background())
	e.now = e.now.Add(10 * time.Minute)
	rows := e.c.Rows()
	if err := e.c.AddStats(context.Background(), rows); err != nil {
		t.Fatal(err)
	}
	if a := *rows[0].Avail30; a < 49 || a > 51 || *rows[0].Alerts30 != 1 {
		t.Fatalf("availability %v, alerts %d", a, *rows[0].Alerts30)
	}
}

func TestAnonymousEvents(t *testing.T) {
	for title, want := range map[string]string{
		"Kunde nicht erreichbar":                          "Kunde nicht erreichbar",
		"Instanz nicht erreichbar":                        "Kunde nicht erreichbar",
		"Instanz wieder erreichbar":                       "Kunde wieder erreichbar",
		"Zustand: Warnung":                                "Zustand: Warnung",
		"Zustand: srv":                                    "",
		"srv nicht erreichbar":                            "",
		"srv wieder erreichbar":                           "",
		"Benutzer „erika“ angelegt":                       "",
		"Warnung: srv · Netzlaufwerk nicht erreichbar":    "Warnung",
		"Kritisch: srv · Netzlaufwerk nicht erreichbar":   "Kritischer Alarm",
		"Wieder OK: srv · Netzlaufwerk nicht erreichbar":  "Alarm beendet",
		"Wieder OK: srv · Netzlaufwerk wieder erreichbar": "Alarm beendet",
	} {
		if got, ok := anonEvent(store.Event{Title: title}); got != want || ok != (want != "") {
			t.Errorf("%s: %q %v", title, got, ok)
		}
	}
}

// The bar of a screen must not be green while a customer has a problem, whatever its alerts say.
func TestBoardAlarmsCountStates(t *testing.T) {
	e := newEnv(t)
	push := func(name, state string, alerts ...model.Alert) string {
		in, _, _, err := e.c.SaveInstance(model.Instance{Name: name, Mode: model.ModePush, Enabled: true})
		if err != nil {
			t.Fatal(err)
		}
		if err := e.c.Ingest(in.ID, summary(state, alerts...), ""); err != nil {
			t.Fatal(err)
		}
		return in.ID
	}
	alarms := func(ids ...string) [2]int {
		t.Helper()
		b := Board{Name: "x", Scope: ScopeInstances, Instances: ids}
		crit, warn, err := e.c.BoardAlarms(context.Background(), []Board{b, b})
		if err != nil {
			t.Fatal(err)
		}
		return [2]int{crit, warn}
	}
	started := e.now.Unix()
	held := push("held", "crit", model.Alert{ID: 1, Severity: "crit", Held: true, Started: started})
	warn := push("warn", "warn")
	ok := push("ok", "ok")
	both := push("both", "crit", model.Alert{ID: 1, Severity: "warn", Started: started}, model.Alert{ID: 2, Severity: "crit", Held: true, Started: started})
	open := push("open", "crit", model.Alert{ID: 1, Severity: "crit", Started: started}, model.Alert{ID: 2, Severity: "crit", Started: started})
	for _, x := range []struct {
		ids  []string
		want [2]int
	}{
		{[]string{ok}, [2]int{0, 0}}, {[]string{held}, [2]int{1, 0}}, {[]string{warn}, [2]int{0, 1}},
		{[]string{both}, [2]int{1, 1}}, {[]string{open}, [2]int{2, 0}}, {[]string{ok, held, warn, open}, [2]int{3, 1}},
	} {
		if got := alarms(x.ids...); got != x.want {
			t.Errorf("%v: %v, want %v", x.ids, got, x.want)
		}
	}
	if err := e.c.SetMaintenance(held, started+3600); err != nil {
		t.Fatal(err)
	}
	if got := alarms(held); got != [2]int{0, 0} {
		t.Errorf("maintenance: %v", got)
	}
}

func TestBarsUseTheLimitsInEffect(t *testing.T) {
	e := newEnv(t)
	s := e.c.Settings()
	s.Thresholds = []model.Threshold{{Metric: "disk.usage", Warn: fl(97), Crit: fl(99)}}
	if errs, err := e.c.SaveSettings(s); err != nil || len(errs) > 0 {
		t.Fatal(err, errs)
	}
	in, _, _, _ := e.c.SaveInstance(model.Instance{Name: "A", Mode: model.ModePush, Enabled: true})
	p, _ := e.c.PolicyFor(in.ID)
	b := Board{Name: "x", Tiles: []Tile{{ID: "b", Kind: TileBar, Measure: "disk"}}}
	state := func(rep *model.CentralReport, details ...model.DeviceDetail) string {
		t.Helper()
		x := summary("ok")
		x.Devices[0].Disk = fl(96)
		x.Central, x.Details = rep, details
		if err := e.c.Ingest(in.ID, x, ""); err != nil {
			t.Fatal(err)
		}
		data, err := e.c.BoardData(context.Background(), b)
		if err != nil || len(data["b"].Items) != 1 {
			t.Fatal(data, err)
		}
		return data["b"].Items[0].State
	}
	active := &model.CentralReport{Accept: true, Rev: p.Rev, Details: true}
	disk := func(id, parent string, c, d float64, limits ...model.Limit) model.DeviceDetail {
		return model.DeviceDetail{ID: id, Parent: parent, Checks: []model.CheckDetail{{Key: "disk", Values: []model.Value{
			{Name: "disk.usage", Instance: "C:", Value: c, Time: e.now.Unix()}, {Name: "disk.usage", Instance: "D:", Value: d, Time: e.now.Unix()}}}}, Limits: limits}
	}
	limit := func(metric string, warn, crit float64) model.Limit {
		return model.Limit{Threshold: model.Threshold{Metric: metric, Warn: fl(warn), Crit: fl(crit)}}
	}
	// without a report of the limits
	if got := state(nil); got != "crit" { // an old container uses the built-in ones
		t.Errorf("old: %s", got)
	}
	if got := state(&model.CentralReport{}); got != "crit" {
		t.Errorf("refused: %s", got)
	}
	if got := state(active); got != "ok" {
		t.Errorf("central ones in use: %s", got)
	}
	local := *active
	local.Local = []string{"disk.usage"}
	if got := state(&local); got != "" {
		t.Errorf("own one of the container: %q", got)
	}
	// with one
	if got := state(active, disk("d1", "", 50, 96, limit("disk.usage", 90, 95))); got != "crit" {
		t.Errorf("reported: %s", got)
	}
	if got := state(active, disk("d1", "", 50, 96, limit("disk.usage", 40, 45), limit("disk.usage:D:", 95, 98))); got != "warn" {
		t.Errorf("reported for the volume: %s", got)
	}
	if got := state(active, model.DeviceDetail{ID: "d1"}, disk("a", "d1", 20, 30, limit("disk.usage", 10, 20)), disk("b", "d1", 50, 96, limit("disk.usage", 90, 98))); got != "warn" {
		t.Errorf("reported by an attached agent: %s", got)
	}
	// they are known after a restart, too
	c, err := New(e.c.St, e.c.Opt)
	if err != nil {
		t.Fatal(err)
	}
	c.Now = e.c.Now
	if data, err := c.BoardData(context.Background(), b); err != nil || data["b"].Items[0].State != "warn" {
		t.Errorf("after a restart: %+v %v", data, err)
	}
}
