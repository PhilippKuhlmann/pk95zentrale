package core

import (
	"context"
	"fmt"
	"log"
	"math/rand/v2"
	"strings"
	"time"

	"pk95zentrale/internal/model"
)

// Demo mode (PK95ZEN_DEMO=1): simulated customer containers push their summaries every
// 30 seconds. One customer went silent two hours ago, one is in maintenance and one is
// fetched over the API (pull) from an address that does not answer. The public demo
// (PK95_DEMO=1) builds on the same customers, see demo_public.go.

type demoDevice struct {
	name, typ, group, host string
	checks                 int
	// problems are the possible bad states with their check and message
	problems []demoProblem
}

type demoProblem struct {
	state, check, msg string
	weight            float64 // chance per round to be active
}

type demoCustomer struct {
	name, group, url string
	silent           bool // stopped reporting 2 h ago
	maint            bool
	devices          []demoDevice
}

// demoCustomers uses only names below .example (RFC 2606) and the networks for documentation
// (RFC 5737).
func demoCustomers() []demoCustomer {
	pve := func(n, host string, p ...demoProblem) demoDevice {
		return demoDevice{name: n, typ: "proxmox", group: "Virtualisierung", host: host, checks: 38, problems: p}
	}
	srv := func(n, host string, p ...demoProblem) demoDevice {
		return demoDevice{name: n, typ: "agent", group: "Server", host: host, checks: 21, problems: p}
	}
	sw := func(n, host string, p ...demoProblem) demoDevice {
		return demoDevice{name: n, typ: "snmp", group: "Netzwerk", host: host, checks: 30, problems: p}
	}
	ups := func(n, host string, p ...demoProblem) demoDevice {
		return demoDevice{name: n, typ: "nut", group: "Netzwerk", host: host, checks: 6, problems: p}
	}
	web := func(n, host string, p ...demoProblem) demoDevice {
		return demoDevice{name: n, typ: "net", group: "Dienste", host: host, checks: 4, problems: p}
	}
	disk := demoProblem{"warn", "Festplatte C:", "Festplatte C: 91 % ≥ 85 %", 0.6}
	return []demoCustomer{
		{name: "Muster GmbH", group: "Kunden/Nord", url: "https://monitor.muster.example", devices: []demoDevice{
			pve("pve-cluster", "192.0.2.5", demoProblem{"warn", "Updates pve2", "12 Updates ausstehend, davon 3 Sicherheitsupdates", 0.3}),
			srv("srv-dc01", "192.0.2.10", disk),
			srv("srv-file01", "192.0.2.11"),
			srv("srv-sql01", "192.0.2.12", demoProblem{"crit", "Dienst MSSQLSERVER", "Dienst MSSQLSERVER gestoppt", 0.08}),
			sw("sw-core", "192.0.2.2"), sw("sw-etage2", "192.0.2.3"),
			ups("usv-serverraum", "192.0.2.4"),
			web("Website", "www.muster.example", demoProblem{"warn", "TLS-Zertifikat", "Zertifikat läuft in 12 Tagen ab", 1}),
		}},
		{name: "Bäckerei Krume", group: "Kunden/Nord", url: "https://monitor.krume.example", devices: []demoDevice{
			srv("kasse-srv", "198.51.100.5"), srv("buero-pc", "198.51.100.20"),
			sw("switch-laden", "198.51.100.2"), web("Onlineshop", "shop.krume.example"),
		}},
		{name: "Kanzlei Recht & Partner", group: "Kunden/Süd", url: "https://monitor.recht-partner.example", devices: []demoDevice{
			pve("pve01", "203.0.113.5", demoProblem{"crit", "ZFS-Pool rpool", "Pool rpool DEGRADED – Platte sdb ausgefallen", 1}),
			srv("dc01", "203.0.113.10"), srv("dms01", "203.0.113.11", demoProblem{"warn", "Arbeitsspeicher", "Arbeitsspeicher 93 % ≥ 90 %", 0.5}),
			sw("sw01", "203.0.113.2"), ups("usv01", "203.0.113.3", demoProblem{"warn", "Akku", "Akku tauschen (Selbsttest fehlgeschlagen)", 1}),
			demoDevice{name: "drucker-empfang", typ: "snmp", group: "Drucker", host: "203.0.113.40", checks: 5,
				problems: []demoProblem{{"warn", "Toner Schwarz", "Toner Schwarz 6 %", 0.7}}},
		}},
		{name: "Autohaus Nord", group: "Kunden/Nord", url: "https://monitor.autohaus-nord.example", devices: []demoDevice{
			pve("pve-a", "192.0.2.5"), pve("pve-b", "192.0.2.6"),
			srv("dms-server", "192.0.2.20"), srv("werkstatt-pc", "192.0.2.30", disk),
			sw("core-sw", "192.0.2.2"), sw("werkstatt-sw", "192.0.2.3", demoProblem{"warn", "Port 24", "Port 24: 1.204 Fehler/min", 0.15}),
			ups("usv", "192.0.2.4"), web("VPN", "vpn.autohaus-nord.example"),
		}},
		{name: "Praxis Dr. Weiß", group: "Kunden/Süd", url: "https://monitor.praxis-weiss.example", devices: []demoDevice{
			srv("praxis-srv", "198.51.100.10", demoProblem{"warn", "Sicherung", "Letzte Sicherung vor 30 Std.", 0.25}),
			srv("empfang", "198.51.100.21"), srv("behandlung1", "198.51.100.22"),
			sw("switch", "198.51.100.2"), ups("usv", "198.51.100.3"),
		}},
		{name: "Hotel Seeblick", group: "Kunden/Süd", url: "https://monitor.hotel-seeblick.example", silent: true, devices: []demoDevice{
			srv("rezeption", "203.0.113.10"), srv("pms-server", "203.0.113.11"), sw("sw-keller", "203.0.113.2"), web("Buchung", "buchen.hotel-seeblick.example"),
		}},
		{name: "Architekturbüro Linie", group: "Kunden/Süd", url: "https://monitor.linie.example", maint: true, devices: []demoDevice{
			pve("pve", "192.0.2.5", demoProblem{"crit", "Knoten pve", "Knoten pve offline (Neustart nach Update)", 1}),
			srv("cad-ws1", "192.0.2.21"), srv("nas", "192.0.2.30"),
		}},
		{name: "Muster IT-Service", url: "https://monitor.muster-it.example", devices: []demoDevice{
			pve("pve-rz1", "198.51.100.5"), pve("pve-rz2", "198.51.100.6"), pve("pbs", "198.51.100.9"),
			srv("mail", "198.51.100.20"), srv("web01", "198.51.100.21"), srv("dns1", "198.51.100.22"),
			sw("rz-core", "198.51.100.2"), ups("rz-usv", "198.51.100.3"),
			web("Webseite", "www.muster-it.example"), web("Kundenportal", "portal.muster-it.example", demoProblem{"crit", "HTTP", "HTTP 502 Bad Gateway", 0.05}),
		}},
	}
}

// demoSummary builds the summary of a simulated customer at now.
func demoSummary(cu demoCustomer, ids map[string]int64, now time.Time, r *rand.Rand) model.Summary {
	s := model.Summary{Instance: cu.name, Version: "1.4.2", URL: cu.url, Time: now.Unix(), State: "ok",
		Counts: map[string]int{"ok": 0, "warn": 0, "crit": 0, "unknown": 0, "maintenance": 0, "disabled": 0}}
	rank := map[string]int{"ok": 0, "unknown": 1, "warn": 2, "crit": 3}
	for i, d := range cu.devices {
		id := fmt.Sprintf("d%02d%s", i, strings.ToLower(strings.ReplaceAll(d.name, " ", "")))
		ds := model.DeviceSummary{ID: id, Name: d.name, Type: d.typ, Group: d.group, Host: d.host, Enabled: true, State: "ok",
			LastSeen: now.Unix() - int64(r.IntN(50)), Checks: map[string]int{"ok": d.checks, "warn": 0, "crit": 0, "unknown": 0}}
		var msgs []string
		for _, p := range d.problems {
			key := cu.name + "|" + d.name + "|" + p.check
			// A problem starts active with its weight and then flips rarely (about every
			// 15 minutes on average), so the demo changes now and then without flickering.
			on, known := ids[key] > 0, ids[key] != 0
			if !known {
				on = r.Float64() < p.weight
			} else if p.weight < 1 && r.Float64() < 0.03 {
				on = !on
			}
			if !on {
				ids[key] = -1
				continue
			}
			if ids[key] < 0 {
				ids[key] = 0
			}
			if ids[key] == 0 {
				ids[""]++                             // sequence of the simulated alert ids
				ids[key] = ids[""] + int64(r.IntN(3)) // + jitter for varied start times; ids stay unique below
				ids[""] = ids[key]
			}
			ds.Checks["ok"]--
			ds.Checks[p.state]++
			msgs = append(msgs, p.msg)
			if rank[p.state] > rank[ds.State] {
				ds.State = p.state
			}
			s.Alerts = append(s.Alerts, model.Alert{ID: ids[key], DeviceID: id, DeviceName: d.name, CheckKey: demoKey(p.check),
				CheckName: p.check, Severity: p.state, Message: p.msg, Started: now.Unix() - ids[key]*97})
		}
		demoLoad(&ds, msgs, r)
		if len(msgs) == 1 {
			ds.Message = msgs[0]
		} else if len(msgs) > 1 {
			ds.Message = fmt.Sprintf("%d Probleme: %s", len(msgs), strings.Join(msgs, "; "))
		}
		s.Counts[ds.State]++
		if rank[ds.State] > rank[s.State] {
			s.State = ds.State
		}
		s.Devices = append(s.Devices, ds)
	}
	return s
}

// demoKey makes up the check key a container would use.
func demoKey(check string) string {
	for word, key := range map[string]string{"Festplatte": "disk:", "Speicher": "pve:storage:", "local": "pve:storage:", "Updates": "updates", "Dienst": "svc:", "Arbeitsspeicher": "mem",
		"CPU": "cpu", "TLS": "net:tls:", "HTTP": "net:http:", "Ping": "net:ping:", "Sicherung": "backup:", "Toner": "snmp:toner:", "Port": "snmp:if:", "Akku": "nut:battery",
		"Last": "nut:load", "Status": "nut:status", "ZFS": "pve:zfs:", "Knoten": "pve:node:", "Temperatur": "snmp:temp:"} {
		if strings.HasPrefix(check, word) {
			if strings.HasSuffix(key, ":") {
				key += check
			}
			return key
		}
	}
	return "check:" + check
}

// demoLoad makes up CPU, memory and disk of servers, fitting their problems.
func demoLoad(d *model.DeviceSummary, problems []string, r *rand.Rand) {
	if d.Type != "agent" && d.Type != "proxmox" {
		return
	}
	base := 0
	for _, x := range d.ID {
		base = (base*31 + int(x)) % 997
	}
	val := func(low, span, salt int) *float64 {
		v := float64(low+(base*salt)%span) + float64(r.IntN(30))/10
		return &v
	}
	d.CPU, d.Mem, d.Disk = val(4, 50, 7), val(38, 42, 13), val(25, 52, 19)
	for _, p := range problems {
		if strings.HasPrefix(p, "Festplatte") {
			d.Disk = ptr(91)
		}
		if strings.HasPrefix(p, "Arbeitsspeicher") {
			d.Mem = ptr(93)
		}
	}
}

// demoReport is what a simulated container says about the thresholds of the Zentrale.
func (c *Core) demoReport(id, name string) *model.CentralReport {
	switch name {
	case "Bäckerei Krume":
		return nil // an old version
	case "Praxis Dr. Weiß":
		return &model.CentralReport{Local: []string{}}
	}
	p, _ := c.PolicyFor(id)
	r := &model.CentralReport{Accept: true, Rev: p.Rev, Local: []string{}}
	if name == "Muster GmbH" {
		r.Local = []string{"disk.usage"}
	}
	return r
}

// demoSetup adds thresholds and dashboards to look at.
func (c *Core) demoSetup(byName map[string]string) error {
	s := c.Settings()
	s.Thresholds = []model.Threshold{{Metric: "disk.usage", Warn: ptr(80), Crit: ptr(92)}, {Metric: "mem.usage", Warn: ptr(88), Crit: ptr(96), Count: 3}, {Metric: "cert.days", Warn: ptr(30), Crit: ptr(10), Below: true}}
	if errs, err := c.SaveSettings(s); err != nil || len(errs) > 0 {
		return fmt.Errorf("demo thresholds: %v %v", err, errs)
	}
	if errs, err := c.SaveInstanceThresholds(byName["Autohaus Nord"], []model.Threshold{{Metric: "disk.usage", Warn: ptr(90), Crit: ptr(97)}}, false); err != nil || len(errs) > 0 {
		return fmt.Errorf("demo thresholds: %v %v", err, errs)
	}
	one := []string{byName["Kanzlei Recht & Partner"]}
	for _, b := range []Board{
		{Name: "Leitstand", Tiles: TemplateTiles("overview")},
		{Name: "Leitstand (anonym)", Anonymous: true, Tiles: TemplateTiles("overview")},
		{Name: "Kundenwand", Tiles: TemplateTiles("wall")},
		{Name: "Kanzlei Recht & Partner", Scope: ScopeInstances, Instances: one, Tiles: TemplateTiles("customer")},
		{Name: "Referenzkunde (anonym)", Scope: ScopeInstances, Instances: one, Anonymous: true, Tiles: TemplateTiles("customer")},
	} {
		if _, errs, err := c.SaveBoard(b); err != nil || len(errs) > 0 {
			return fmt.Errorf("demo dashboard %s: %v %v", b.Name, err, errs)
		}
	}
	return nil
}

// StartDemo creates the simulated customers (once) and feeds them until ctx is done.
func (c *Core) StartDemo(ctx context.Context) error {
	if c.Opt.PublicDemo {
		return c.startPublicDemo(ctx)
	}
	c.mu.Lock()
	empty := len(c.inst) == 0
	c.mu.Unlock()
	customers := demoCustomers()
	byName := map[string]string{}
	if empty {
		now := c.Now()
		for _, cu := range customers {
			in, _, errs, err := c.SaveInstance(model.Instance{Name: cu.name, Group: cu.group, Mode: model.ModePush, Interval: 1, Enabled: true})
			if err != nil || len(errs) > 0 {
				return fmt.Errorf("demo instance %s: %v %v", cu.name, err, errs)
			}
			byName[cu.name] = in.ID
			if cu.maint {
				_ = c.SetMaintenance(in.ID, now.Add(3*time.Hour).Unix())
			}
			c.demoBackfill(in.ID, cu, now)
		}
		// A pull instance whose container does not answer (shows the error handling).
		if _, _, _, err := c.SaveInstance(model.Instance{Name: "Stadtwerke Süd", Group: "Kunden/Süd", Mode: model.ModePull, Interval: 1,
			Enabled: true, URL: "https://127.0.0.1:1", APIToken: "pk95_demo0000000000000000000000000000000000", Insecure: true}); err != nil {
			return err
		}
		if err := c.demoSetup(byName); err != nil {
			return err
		}
	} else {
		for _, r := range c.Rows() {
			byName[r.Name] = r.ID
		}
	}
	r := rand.New(rand.NewPCG(uint64(time.Now().UnixNano()), 95))
	ids := map[string]int64{}
	feed := func(first bool) {
		now := c.Now()
		for _, cu := range customers {
			id := byName[cu.name]
			if id == "" {
				continue
			}
			if cu.silent {
				if first && empty {
					c.demoIngestAt(id, demoSummary(cu, ids, now.Add(-2*time.Hour), r), now.Add(-2*time.Hour), "127.0.0.1")
				}
				continue
			}
			sum := demoSummary(cu, ids, now, r)
			sum.Central = c.demoReport(id, cu.name)
			if err := c.Ingest(id, sum, "127.0.0.1"); err != nil {
				log.Printf("demo %s: %v", cu.name, err)
			}
		}
	}
	feed(true)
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

// demoIngestAt stores a summary as if it had arrived at t (the silent customer).
func (c *Core) demoIngestAt(id string, s model.Summary, t time.Time, remoteIP string) {
	s.Central = c.demoReport(id, s.Instance)
	c.mu.Lock()
	st := c.st[id]
	st.Summary, st.LastSeen, st.Summaries, st.RemoteIP = &s, t.Unix(), 1, remoteIP
	st.State, st.Since = normState(s.State), t.Unix()
	c.saveLocked(st)
	c.mu.Unlock()
	_, _, _ = c.St.SyncAlerts(id, s.Alerts, t.Unix())
}

// demoBackfill writes a week of state history (with a few short outages and warnings) and
// some ended alerts, so the state bars and the alert history are not empty.
func (c *Core) demoBackfill(id string, cu demoCustomer, now time.Time) {
	r := rand.New(rand.NewPCG(uint64(len(cu.name)), 7))
	start := now.Add(-7 * 24 * time.Hour).Unix()
	t := start
	state := "ok"
	_ = c.St.AddHistory(id, t, state)
	for t < now.Unix()-3600 {
		t += int64(1800 + r.IntN(6*3600))
		next := "ok"
		switch x := r.Float64(); {
		case x < 0.08:
			next = "offline"
		case x < 0.35:
			next = "warn"
		case x < 0.42:
			next = "crit"
		}
		if next == state {
			continue
		}
		_ = c.St.AddHistory(id, t, next)
		if next == "warn" || next == "crit" {
			rid := 100000 + int64(r.IntN(900000))
			sev := next
			d := cu.devices[r.IntN(len(cu.devices))]
			_, _, _ = c.St.SyncAlerts(id, []model.Alert{{ID: rid, DeviceID: "x", DeviceName: d.name, CheckName: "Arbeitsspeicher",
				Severity: sev, Message: "Arbeitsspeicher 94 % ≥ 90 %", Started: t}}, t)
			_, _, _ = c.St.SyncAlerts(id, nil, t+int64(600+r.IntN(5400)))
		}
		state = next
		// short stretches of trouble, then back to ok
		t += int64(300 + r.IntN(3000))
		_ = c.St.AddHistory(id, t, "ok")
		state = "ok"
	}
	if cu.silent {
		_ = c.St.AddHistory(id, now.Add(-2*time.Hour).Unix(), "ok")
	}
	c.mu.Lock()
	st := c.st[id]
	st.State, st.Since = model.StateNew, now.Unix()
	c.mu.Unlock()
}
