package core

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math/rand/v2"
	"net/netip"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"

	"pk95zentrale/internal/model"
	"pk95zentrale/internal/notify"
	"pk95zentrale/internal/store"
)

// Public demo (PK95_DEMO=1): the demo server of the PK95 website. It uses the simulated
// customers of demo.go, but only with example addresses, with a month of history, and with
// every way out of the process replaced by the simulation: pulls are answered by demoSim and
// notifications are dropped. The write lock sits in internal/api (demo.go there).

// Networks for documentation (RFC 5737), used instead of the LAN addresses of demo.go.
var demoNets = []string{"192.0.2.", "198.51.100.", "203.0.113."}

// demoDomains maps every simulated customer to its domain below .example (RFC 2606).
var demoDomains = map[string]string{
	"Muster GmbH":             "muster.example",
	"Bäckerei Krume":          "krume.example",
	"Kanzlei Recht & Partner": "recht-partner.example",
	"Autohaus Nord":           "autohaus-nord.example",
	"Praxis Dr. Weiß":         "praxis-weiss.example",
	"Hotel Seeblick":          "hotel-seeblick.example",
	"Architekturbüro Linie":   "linie.example",
	"PK95 intern":             "muster-it.example",
}

const (
	demoPullCustomer = "Autohaus Nord"  // fetched over the API, so the checks of its devices can be opened
	demoDeadCustomer = "Stadtwerke Süd" // fetched over the API, but never answers
	demoDeadURL      = "https://monitor.stadtwerke-sued.example"
	demoHistoryDays  = 30
)

// publicCustomers are the customers of demo.go with example names and addresses only.
func publicCustomers() []demoCustomer {
	list := demoCustomers()
	for i := range list {
		cu := &list[i]
		domain := demoDomains[cu.name]
		cu.url = "https://monitor." + domain
		for j := range cu.devices {
			d := &cu.devices[j]
			switch {
			case d.name == "pk95.de":
				d.name, d.host = "Webseite", "www."+domain
			case isIP(d.host):
				d.host = demoNets[i%len(demoNets)] + d.host[strings.LastIndexByte(d.host, '.')+1:]
			default:
				label, _, _ := strings.Cut(d.host, ".")
				d.host = label + "." + domain
			}
		}
		if cu.name == "PK95 intern" {
			cu.name = "Muster IT-Service"
		}
	}
	return list
}

func isIP(s string) bool {
	_, err := netip.ParseAddr(s)
	return err == nil
}

// demoSim holds the state of the simulated containers and answers the pulls.
type demoSim struct {
	mu     sync.Mutex
	r      *rand.Rand
	ids    map[string]int64
	latest map[string]model.Summary // by id of the pull instance
}

func (s *demoSim) summary(cu demoCustomer, now time.Time) model.Summary {
	s.mu.Lock()
	defer s.mu.Unlock()
	return demoSummary(cu, s.ids, now, s.r)
}

// get answers the external API of a container without any connection (Core.get).
func (s *demoSim) get(_ context.Context, in model.Instance, path string, v any, _ *CertInfo) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	sum, ok := s.latest[in.ID]
	if !ok {
		return errors.New("Verbindung abgelehnt – läuft der Container, stimmt der Port?")
	}
	var answer any = sum
	if id, isDevice := strings.CutPrefix(path, "/api/v1/devices/"); isDevice {
		answer = nil
		for _, d := range sum.Devices {
			if url.PathEscape(d.ID) == id {
				answer = map[string]any{"device": d, "checks": demoChecks(d, sum.Alerts)}
			}
		}
		if answer == nil {
			return store.ErrNotFound
		}
	}
	b, err := json.Marshal(answer)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, v)
}

// demoCheck is a check as GET /api/v1/devices/{id} of a container reports it.
type demoCheck struct {
	Key   string `json:"key"`
	Name  string `json:"name"`
	Group string `json:"group"`
	State string `json:"state"`
	Msg   string `json:"msg"`
}

// demoChecks makes up the checks of a device: as many as its summary counts, the bad ones
// matching its alerts.
func demoChecks(d model.DeviceSummary, alerts []model.Alert) []demoCheck {
	out := []demoCheck{}
	add := func(group, name, state, msg string) {
		out = append(out, demoCheck{Key: "demo:" + name, Name: name, Group: group, State: state, Msg: msg})
	}
	bad := map[string]bool{}
	for _, a := range alerts {
		if a.DeviceID == d.ID {
			bad[a.CheckName] = true
			add("Auffällig", a.CheckName, a.Severity, a.Message)
		}
	}
	total := 0
	for _, n := range d.Checks {
		total += n
	}
	type c struct{ group, name, msg string }
	var good []c
	switch d.Type {
	case "proxmox":
		good = []c{{"Knoten", "CPU", "14 % Auslastung"}, {"Knoten", "Arbeitsspeicher", "78 GiB von 128 GiB belegt (61 %)"}, {"Knoten", "Last", "2,1 bei 32 Kernen"},
			{"Knoten", "Root-Platte", "21 % belegt"}, {"Knoten", "Auslagerung", "nicht benutzt"}, {"Knoten", "Updates", "System ist aktuell"},
			{"Speicher", "local", "34 % belegt"}, {"Speicher", "local-zfs", "57 % belegt"}, {"Speicher", "ZFS-Pool rpool", "ONLINE, letzter Scrub ohne Fehler"},
			{"Platten", "Platte sda", "SMART PASSED, 31 °C"}, {"Platten", "Platte sdb", "SMART PASSED, 32 °C"}, {"Platten", "Platte sdc", "SMART PASSED, 31 °C"},
			{"Platten", "Platte sdd", "SMART PASSED, 33 °C"}, {"Sicherung", "Sicherungen", "alle erfolgreich"}}
		for i := 1; len(good) < 60; i++ {
			good = append(good, c{"Gäste", fmt.Sprintf("VM %d", 100+i), "läuft"})
		}
	case "agent":
		good = []c{{"System", "CPU", "6 % Auslastung"}, {"System", "Arbeitsspeicher", "5,3 GiB von 8,0 GiB belegt (66 %)"}, {"Festplatten", "Festplatte C:", "61 % belegt"},
			{"Festplatten", "Festplatte D:", "44 % belegt"}, {"Netzwerk", "Netzwerk Ethernet0", "Empfang 1,3 MB/s, Senden 0,4 MB/s"}, {"System", "Updates", "System ist aktuell"},
			{"System", "Ereignisprotokoll", "keine Fehler in 24 Std."}, {"System", "Auslagerung", "2 % benutzt"}, {"Status", "Erreichbarkeit", "Agent meldet sich"}, {"System", "System", "Laufzeit 23 Tage 4 Std."}}
		for _, n := range []string{"Druckwarteschlange", "DNS-Client", "DHCP-Client", "Windows-Zeitgeber", "Server", "Arbeitsstationsdienst", "Aufgabenplanung", "Ereignisprotokoll-Dienst", "Windows-Firewall", "Remotedesktopdienste", "Anmeldedienst", "Benutzerprofildienst"} {
			good = append(good, c{"Dienste", "Dienst " + n, "läuft"})
		}
	case "nut":
		good = []c{{"USV", "Akku", "100 %"}, {"USV", "Restlaufzeit", "38 Min."}, {"USV", "Last", "27 %"}, {"USV", "Eingangsspannung", "231 V"},
			{"USV", "Ausgangsspannung", "230 V"}, {"USV", "Status", "Netzbetrieb"}}
	case "net":
		good = []c{{"Dienste", "Ping", "11 ms, kein Verlust"}, {"Dienste", "HTTP", "200 OK in 84 ms"}, {"Dienste", "TLS-Zertifikat", "noch 61 Tage gültig"},
			{"Dienste", "DNS", "Antwort in 9 ms"}}
	default:
		good = []c{{"System", "CPU", "9 % Auslastung"}, {"System", "Arbeitsspeicher", "41 % belegt"}, {"System", "Temperatur", "44 °C"},
			{"System", "Lüfter", "alle in Ordnung"}, {"System", "Netzteil", "in Ordnung"}, {"System", "Laufzeit", "112 Tage"}}
		for i := 1; len(good) < 60; i++ {
			good = append(good, c{"Ports", fmt.Sprintf("Port %d", i), "verbunden, 1 Gbit/s"})
		}
	}
	for _, g := range good {
		if len(out) >= total {
			break
		}
		if !bad[g.name] {
			add(g.group, g.name, "ok", g.msg)
		}
	}
	return out
}

// demoNoNotify drops every notification of the public demo.
func demoNoNotify(context.Context, notify.Settings, notify.Message) error { return nil }

// demoNoGet refuses every pull until the simulation answers them.
func demoNoGet(context.Context, model.Instance, string, any, *CertInfo) error {
	return errors.New("In der Demo werden keine Verbindungen aufgebaut.")
}

// startPublicDemo creates the sample data in the (empty, temporary) database and keeps the
// simulated customers reporting until ctx is done.
func (c *Core) startPublicDemo(ctx context.Context) error {
	now := c.Now()
	sim := &demoSim{r: rand.New(rand.NewPCG(uint64(now.UnixNano()), 95)), ids: map[string]int64{}, latest: map[string]model.Summary{}}
	c.get = sim.get

	s := defaultSettings()
	s.General.Name, s.General.PublicURL = "Muster IT-Service", "https://zentrale.muster-it.example"
	s.Alerts.Forward = "crit"
	s.Notify.MailEnabled, s.Notify.SMTPHost = true, "mail.muster-it.example"
	s.Notify.MailFrom, s.Notify.MailTo = "zentrale@muster-it.example", "technik@muster-it.example"
	if errs, err := c.SaveSettings(s); err != nil || len(errs) > 0 {
		return fmt.Errorf("demo settings: %v %v", err, errs)
	}

	customers := publicCustomers()
	ids := make([]string, len(customers))
	calm := map[string]int64{} // instance id → last change of its history
	var past []demoTrouble
	for i, cu := range customers {
		in := model.Instance{Name: cu.name, Group: cu.group, Mode: model.ModePush, Interval: 1, Enabled: true}
		if cu.name == demoPullCustomer {
			in.Mode, in.URL, in.APIToken = model.ModePull, cu.url, "pk95_demo"
		}
		id, err := c.demoInstance(in, now.Add(-time.Duration(60+17*i)*24*time.Hour))
		if err != nil {
			return err
		}
		ids[i] = id
		if cu.maint {
			if err := c.SetMaintenance(id, now.Add(3*time.Hour).Unix()); err != nil {
				return err
			}
		}
		list, last, err := c.demoHistory(id, cu, now, sim.r)
		if err != nil {
			return err
		}
		past, calm[id] = append(past, list...), last
	}
	dead, err := c.demoInstance(model.Instance{Name: demoDeadCustomer, Group: "Kunden/Süd", Mode: model.ModePull, Interval: 1, Enabled: true,
		URL: demoDeadURL, APIToken: "pk95_demo"}, now.Add(-50*time.Minute))
	if err != nil {
		return err
	}
	// Alerts of all customers in the order they happened: the lists sort by id.
	sort.SliceStable(past, func(i, j int) bool { return past[i].from < past[j].from })
	for n, t := range past {
		if t.state == model.StateOffline {
			continue
		}
		a := model.Alert{ID: int64(1_000_000 + n), DeviceID: "past", DeviceName: t.device, CheckName: t.check, Severity: t.state, Message: t.msg, Started: t.from}
		if _, _, err := c.St.SyncAlerts(t.instance, []model.Alert{a}, t.from); err != nil {
			return err
		}
		if _, _, err := c.St.SyncAlerts(t.instance, nil, t.to); err != nil {
			return err
		}
	}

	feed := func(first bool) {
		now := c.Now()
		for i, cu := range customers {
			sender := fmt.Sprintf("%s%d", demoNets[i%len(demoNets)], 200+i)
			switch {
			case cu.silent && first:
				c.demoIngestAt(ids[i], sim.summary(cu, now.Add(-2*time.Hour)), now.Add(-2*time.Hour), sender)
			case cu.silent:
			case cu.name == demoPullCustomer:
				sum := sim.summary(cu, now)
				sim.mu.Lock()
				sim.latest[ids[i]] = sum
				sim.mu.Unlock()
			default:
				if err := c.Ingest(ids[i], sim.summary(cu, now), sender); err != nil {
					log.Printf("demo %s: %v", cu.name, err)
				}
			}
		}
	}
	feed(true)
	for i, cu := range customers {
		if cu.name == demoPullCustomer {
			if err := c.PullNow(ctx, ids[i]); err != nil {
				return fmt.Errorf("demo pull: %w", err)
			}
		}
	}
	_ = c.PullNow(ctx, dead) // fails by design: shows an instance that cannot be reached

	if err := c.demoSettle(ctx, calm, dead, past, now); err != nil {
		return err
	}
	go func() {
		t := time.NewTicker(30 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				feed(false)
			}
		}
	}()
	return nil
}

// demoInstance creates an instance as if it had been added at created.
func (c *Core) demoInstance(in model.Instance, created time.Time) (string, error) {
	in, _, errs, err := c.SaveInstance(in)
	if err != nil || len(errs) > 0 {
		return "", fmt.Errorf("demo instance %s: %v %v", in.Name, err, errs)
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	in.Created = created.Unix()
	c.inst[in.ID] = in
	return in.ID, c.St.Put(kindInstance, in.ID, in)
}

// demoTrouble is a past stretch of an instance: offline, or a device with a warn/crit alert.
type demoTrouble struct {
	instance, name, state string
	device, check, msg    string
	from, to              int64
}

// demoPast are typical problems per device type for the history.
var demoPast = map[string][][2]string{
	"proxmox": {{"Updates", "9 Updates ausstehend, davon 2 Sicherheitsupdates"}, {"Sicherungen", "Sicherung von VM 104 fehlgeschlagen"}, {"local-zfs", "Speicherbelegung 87 % ≥ 85 %"}},
	"agent":   {{"Arbeitsspeicher", "Arbeitsspeicher 94 % ≥ 90 %"}, {"CPU", "CPU-Auslastung 97 % ≥ 90 %"}, {"Festplatte C:", "Festplatte C: 88 % ≥ 85 %"}, {"Updates", "Neustart nötig"}},
	"snmp":    {{"Port 12", "Port 12 ist ausgefallen"}, {"Temperatur", "Temperatur 71 °C ≥ 70 °C"}},
	"nut":     {{"Status", "USV im Batteriebetrieb"}, {"Last", "USV-Last 83 % ≥ 80 %"}},
	"net":     {{"HTTP", "Antwortzeit 4.210 ms ≥ 3.000 ms"}, {"Ping", "Paketverlust 20 %"}},
}

// demoHistory writes a month of states of an instance, ending in "ok", and returns the
// troubles in it and the time of the last change.
func (c *Core) demoHistory(id string, cu demoCustomer, now time.Time, r *rand.Rand) ([]demoTrouble, int64, error) {
	t := now.AddDate(0, 0, -demoHistoryDays).Unix()
	end := now.Add(-3 * time.Hour).Unix()
	last := t
	var out []demoTrouble
	if err := c.St.AddHistory(id, t, model.StateOK); err != nil {
		return nil, 0, err
	}
	for {
		t += int64(5*3600 + r.IntN(20*3600))
		to := t + int64(600+r.IntN(5400))
		if to >= end {
			return out, last, nil
		}
		x := demoTrouble{instance: id, name: cu.name, from: t, to: to}
		switch p := r.Float64(); {
		case p < 0.12:
			x.state = model.StateOffline
			x.to = t + int64(300+r.IntN(1500))
		case p < 0.8:
			x.state = model.StateWarn
		default:
			x.state = model.StateCrit
		}
		if x.state != model.StateOffline {
			d := cu.devices[r.IntN(len(cu.devices))]
			list := demoPast[d.typ]
			p := list[r.IntN(len(list))]
			x.device, x.check, x.msg = d.name, p[0], p[1]
		}
		if err := c.St.AddHistory(id, x.from, x.state); err != nil {
			return nil, 0, err
		}
		if err := c.St.AddHistory(id, x.to, model.StateOK); err != nil {
			return nil, 0, err
		}
		out = append(out, x)
		t, last = x.to, x.to
	}
}

// demoSettle makes the fresh data look as if the Zentrale had been running all along: the
// current states began with their alerts, and the event log tells the history instead of the
// creation of the sample data.
func (c *Core) demoSettle(ctx context.Context, calm map[string]int64, dead string, past []demoTrouble, now time.Time) error {
	var events []store.Event
	ev := func(ts int64, sev, source, title, body, id string) {
		events = append(events, store.Event{TS: ts, Severity: sev, Source: source, Title: title, Body: body, InstanceID: id})
	}
	sevOf := map[string]string{"crit": "critical", "warn": "warning"}
	for _, t := range past {
		if t.state == model.StateOffline {
			ev(t.from, "critical", t.name, "Instanz nicht erreichbar", "Seit 5 Min. keine Zusammenfassung mehr (erwartet alle 1 Min.).", t.instance)
			ev(t.to, "info", t.name, "Instanz wieder erreichbar", "Zustand: OK.", t.instance)
			continue
		}
		a := store.Alert{DeviceName: t.device, CheckName: t.check, Severity: t.state}
		ev(t.from, sevOf[t.state], t.name, alertTitle(a), t.msg, t.instance)
		ev(t.to, "info", t.name, "Wieder OK: "+alertSubject(a), "", t.instance)
	}

	active, err := c.St.ActiveAlerts(ctx)
	if err != nil {
		return err
	}
	began := map[string]int64{} // instance id + severity → start of the oldest open alert
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, a := range active {
		k := a.InstanceID + a.Severity
		if began[k] == 0 || a.Started < began[k] {
			began[k] = a.Started
		}
		ev(a.Started, sevOf[a.Severity], displayName(c.inst[a.InstanceID], c.st[a.InstanceID]), alertTitle(a), a.Message, a.InstanceID)
	}
	for id, in := range c.inst {
		st, name := c.st[id], displayName(in, c.st[id])
		switch {
		case id == dead:
			st.Since = in.Created
			ev(in.Created, "info", "Instanz", fmt.Sprintf("Instanz „%s“ angelegt", name), modeText(in), id)
			ev(in.Created+5, "critical", name, "Instanz nicht erreichbar", st.Error, id)
		case now.Unix()-st.LastSeen > staleAfter(in):
			st.State, st.Since = model.StateOffline, st.LastSeen+staleAfter(in)
			ev(st.Since, "critical", name, "Instanz nicht erreichbar", "Seit 5 Min. keine Zusammenfassung mehr (erwartet alle 1 Min.).", id)
		default:
			st.Since = calm[id]
			if b := began[id+st.State]; b != 0 {
				st.Since = b
			}
		}
		if st.LastSeen > 0 {
			st.Summaries = (st.LastSeen - in.Created) / 60
		}
		if inMaintenance(in, now.Unix()) {
			ev(now.Add(-20*time.Minute).Unix(), "info", "Instanz", fmt.Sprintf("Wartung für „%s“", name),
				"Bis "+time.Unix(in.MaintenanceUntil, 0).Format("02.01.2006 15:04")+" keine Benachrichtigungen.", id)
		}
		if err := c.St.AddHistory(id, st.Since, st.State); err != nil {
			return err
		}
		if err := c.St.SaveStatus(*st); err != nil {
			return err
		}
	}
	sort.SliceStable(events, func(i, j int) bool { return events[i].TS < events[j].TS })
	return c.St.ReplaceEvents(events)
}
