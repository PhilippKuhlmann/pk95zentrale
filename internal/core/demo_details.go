package core

import (
	"context"
	"fmt"
	"hash/fnv"
	"log"
	"math"
	"strings"
	"time"

	"pk95zentrale/internal/model"
)

// Checks and values of the simulated devices. All values follow from the device, the metric and
// the time, so the made up past fits the present.

func demoHash(parts ...any) uint64 {
	h := fnv.New64a()
	fmt.Fprint(h, parts...)
	return h.Sum64()
}

// demoValue is a value between lo and hi at ts: a level of its own, busier during office hours
// (by load), with some noise.
func demoValue(d model.DeviceSummary, metric string, ts int64, lo, hi, load float64) float64 {
	seed := demoHash(d.Host, d.ID, metric)
	unit := func(n uint64) float64 { return float64(n%1000) / 1000 }
	level := 0.15 + 0.5*unit(seed)
	t := time.Unix(ts, 0)
	busy := 0.0
	if wd := t.Weekday(); wd != time.Saturday && wd != time.Sunday {
		h := float64(t.Hour()) + float64(t.Minute())/60
		busy = math.Max(0, math.Sin((h-7)/11*math.Pi))
		if h < 7 || h > 18 {
			busy = 0
		}
	}
	noise := unit(demoHash(seed, ts/300)) - 0.5
	v := level + load*(0.35*busy+0.15*noise) + 0.02*math.Sin(float64(ts)/90000+float64(seed%7))
	return math.Round((lo+(hi-lo)*math.Min(1, math.Max(0, v)))*10) / 10
}

// demoLoad makes up CPU, memory and disk of servers at ts, fitting their problems.
func demoLoad(d *model.DeviceSummary, problems []string, ts int64) {
	if d.Type != "agent" && d.Type != "proxmox" {
		return
	}
	d.CPU = ptr(demoValue(*d, "cpu.usage", ts, 2, 80, 1))
	d.Mem = ptr(demoValue(*d, "mem.usage", ts, 30, 84, 0.4))
	d.Disk = ptr(demoValue(*d, "disk.usage", ts, 20, 82, 0))
	for _, p := range problems {
		if strings.HasPrefix(p, "Festplatte") {
			d.Disk = ptr(91)
		}
		if strings.HasPrefix(p, "Arbeitsspeicher") {
			d.Mem = ptr(93)
		}
	}
}

func demoNum(v float64) string { return strings.Replace(fmt.Sprintf("%.0f", v), ".", ",", 1) }

// demoDetail makes up the checks of a device at ts: as many as its summary counts, the bad ones
// matching its alerts.
func demoDetail(d model.DeviceSummary, alerts []model.Alert, ts int64) model.DeviceDetail {
	out := model.DeviceDetail{ID: d.ID, Name: d.Name, Type: d.Type, State: d.State, LastPoll: ts, LastOK: ts, Checks: []model.CheckDetail{}}
	if d.Type == "agent" {
		out.System, out.Agent = "Microsoft Windows Server 2022 Standard", "1.4.2"
	}
	val := func(name, inst, unit string, v float64) model.Value {
		return model.Value{Name: name, Instance: inst, Unit: unit, Value: v, Time: ts}
	}
	wave := func(name, inst, unit string, lo, hi, load float64) model.Value {
		return val(name, inst, unit, demoValue(d, name+inst, ts, lo, hi, load))
	}
	bad, problems := map[string]bool{}, []string{}
	total := 0
	for _, n := range d.Checks {
		total += n
	}
	for _, a := range alerts {
		if a.DeviceID == d.ID {
			problems = append(problems, a.Message)
		}
	}
	demoLoad(&d, problems, ts)
	num := func(p *float64) float64 {
		if p == nil {
			return 0
		}
		return *p
	}
	type c struct {
		group, name, msg string // a %s in msg takes the first value
		values           []model.Value
		facts            map[string]string
	}
	var good []c
	switch d.Type {
	case "proxmox":
		good = []c{{"Knoten", "CPU", "%s % Auslastung", []model.Value{val("cpu.usage", "", "%", num(d.CPU))}, map[string]string{"Modell": "2 × Beispiel-CPU 16C", "Kerne": "32"}},
			{"Knoten", "Arbeitsspeicher", "%s % belegt", []model.Value{val("mem.usage", "", "%", num(d.Mem))}, map[string]string{"Größe": "128 GiB"}},
			{"Knoten", "Last", "bei 32 Kernen", []model.Value{wave("cpu.load1", "", "", 0.4, 14, 1)}, nil},
			{"Knoten", "Root-Platte", "%s % belegt", []model.Value{val("disk.usage", "/", "%", num(d.Disk))}, nil},
			{"Knoten", "Auslagerung", "nicht benutzt", nil, nil}, {"Knoten", "Updates", "System ist aktuell", nil, nil},
			{"Speicher", "local", "%s % belegt", []model.Value{wave("storage.usage", "local", "%", 10, 80, 0)}, nil},
			{"Speicher", "local-zfs", "%s % belegt", []model.Value{wave("storage.usage", "local-zfs", "%", 20, 80, 0)}, nil},
			{"Speicher", "ZFS-Pool rpool", "ONLINE, letzter Scrub ohne Fehler", nil, nil}}
		for _, p := range []string{"sda", "sdb", "sdc", "sdd"} {
			good = append(good, c{"Platten", "Platte " + p, "SMART PASSED, %s °C", []model.Value{wave("disk.temp", p, "°C", 28, 38, 0.6)}, nil})
		}
		good = append(good, c{"Sicherungen", "Sicherungen", "alle erfolgreich", nil, nil})
		// containers report how full their root disk is, VMs do not
		for i, size := range []string{"8 GiB", "20 GiB", "32 GiB"} {
			ct := fmt.Sprintf("ct/%d", 201+i)
			good = append(good, c{"Gäste", fmt.Sprintf("CT %d", 201+i), "läuft", []model.Value{wave("guest.cpu", ct, "%", 1, 50, 1),
				wave("guest.mem", ct, "%", 20, 80, 0.3), wave("guest.disk", ct, "%", 25, 82, 0)}, map[string]string{"Root-Platte": size}})
		}
		for i := range 3 {
			vm := fmt.Sprintf("vm/%d", 101+i)
			good = append(good, c{"Sicherungen", fmt.Sprintf("Sicherung VM %d", 101+i), "Letzte Sicherung vor %s Stunden", []model.Value{wave("backup.age", vm, "h", 4, 20, 0.5),
				wave("backup.shrink", vm, "%", 0, 12, 0.2), wave("backup.duration", vm, "s", 400, 2600, 0.2), wave("backup.longer", vm, "%", 0, 15, 0.2)}, nil})
		}
		for i := 1; len(good) < 60; i++ {
			g := c{"Gäste", fmt.Sprintf("VM %d", 100+i), "läuft", nil, nil}
			if vm := fmt.Sprintf("vm/%d", 100+i); i <= 6 {
				g.values = []model.Value{wave("guest.cpu", vm, "%", 1, 70, 1), wave("guest.mem", vm, "%", 30, 85, 0.3)}
			}
			good = append(good, g)
		}
	case "agent":
		good = []c{{"System", "CPU", "%s % Auslastung", []model.Value{val("cpu.usage", "", "%", num(d.CPU))}, map[string]string{"Kerne": "8"}},
			{"System", "Arbeitsspeicher", "%s % belegt", []model.Value{val("mem.usage", "", "%", num(d.Mem))}, map[string]string{"Größe": "32 GiB"}},
			{"Festplatten", "Festplatte C:", "%s % belegt", []model.Value{val("disk.usage", "C:", "%", num(d.Disk))}, nil},
			{"Festplatten", "Festplatte D:", "%s % belegt", []model.Value{wave("disk.usage", "D:", "%", 20, 75, 0)}, nil},
			{"Netzwerk", "Netzwerk Ethernet0", "verbunden, 1 Gbit/s", []model.Value{wave("net.rx", "Ethernet0", "B/s", 2e4, 9e6, 1), wave("net.tx", "Ethernet0", "B/s", 1e4, 4e6, 1)}, nil},
			{"System", "Updates", "System ist aktuell", nil, nil}, {"System", "Ereignisprotokoll", "keine Fehler in 24 Std.", nil, nil},
			{"System", "Auslagerung", "%s % benutzt", []model.Value{wave("swap.usage", "", "%", 0, 12, 0.3)}, nil},
			{"Status", "Erreichbarkeit", "Agent meldet sich", nil, nil}, {"System", "System", "in Betrieb", nil, map[string]string{"Betriebssystem": "Windows Server 2022"}}}
		for _, n := range []string{"Druckwarteschlange", "DNS-Client", "DHCP-Client", "Windows-Zeitgeber", "Server", "Arbeitsstationsdienst", "Aufgabenplanung", "Ereignisprotokoll-Dienst", "Windows-Firewall", "Remotedesktopdienste", "Anmeldedienst", "Benutzerprofildienst"} {
			good = append(good, c{"Dienste", "Dienst " + n, "läuft", nil, nil})
		}
	case "nut":
		good = []c{{"USV", "Akku", "%s %", []model.Value{val("ups.battery", "", "%", 100)}, nil},
			{"USV", "Restlaufzeit", "%s Min.", []model.Value{wave("ups.runtime", "", "min", 25, 60, 0.3)}, nil},
			{"USV", "Last", "%s %", []model.Value{wave("ups.load", "", "%", 10, 60, 0.5)}, nil},
			{"USV", "Eingangsspannung", "%s V", []model.Value{wave("ups.input", "", "V", 226, 236, 1)}, nil},
			{"USV", "Ausgangsspannung", "%s V", []model.Value{val("ups.output", "", "V", 230)}, nil}, {"USV", "Status", "Netzbetrieb", nil, nil}}
	case "net":
		good = []c{{"Dienste", "Ping", "%s ms, kein Verlust", []model.Value{wave("ping.rtt", "", "ms", 4, 40, 0.5), val("ping.loss", "", "%", 0)}, nil},
			{"Dienste", "HTTP", "200 OK in %s ms", []model.Value{wave("http.time", "", "ms", 40, 400, 0.8)}, nil},
			{"Dienste", "TLS-Zertifikat", "noch 61 Tage gültig", []model.Value{val("cert.days", "", "d", 61)}, nil},
			{"Dienste", "DNS", "Antwort in %s ms", []model.Value{wave("dns.time", "", "ms", 3, 30, 0.6)}, nil}}
	default:
		good = []c{{"System", "CPU", "%s % Auslastung", []model.Value{wave("cpu.usage", "", "%", 3, 40, 0.6)}, nil},
			{"System", "Arbeitsspeicher", "%s % belegt", []model.Value{wave("mem.usage", "", "%", 25, 60, 0)}, nil},
			{"System", "Temperatur", "%s °C", []model.Value{wave("temp", "", "°C", 34, 52, 0.4)}, nil},
			{"System", "Lüfter", "alle in Ordnung", nil, nil}, {"System", "Netzteil", "in Ordnung", nil, nil}, {"System", "Laufzeit", "112 Tage", nil, nil}}
		for i := 1; len(good) < 60; i++ {
			g := c{"Ports", fmt.Sprintf("Port %d", i), "Verbunden, 1 Gbit/s", nil, map[string]string{"Status": "verbunden", "Geschwindigkeit": "1 Gbit/s"}}
			if p := fmt.Sprintf("Port %d", i); i <= 6 {
				g.values = []model.Value{wave("if.rx", p, "B/s", 1e3, 3e7, 1), wave("if.tx", p, "B/s", 1e3, 2e7, 1)}
			}
			good = append(good, g)
		}
	}
	byName := map[string]c{}
	for _, g := range good {
		byName[g.name] = g
	}
	for _, a := range alerts {
		if a.DeviceID == d.ID {
			bad[a.CheckName] = true
			g := byName[a.CheckName]
			if g.group == "" {
				g.group = "Weitere"
			}
			out.Checks = append(out.Checks, model.CheckDetail{Key: a.CheckKey, Name: a.CheckName, Group: g.group, State: a.Severity, Message: a.Message, Since: a.Started, Facts: g.facts, Values: g.values})
		}
	}
	for _, g := range good {
		if len(out.Checks) >= total {
			break
		}
		if bad[g.name] {
			continue
		}
		if len(g.values) > 0 {
			g.msg = strings.Replace(g.msg, "%s", demoNum(g.values[0].Value), 1)
		}
		state := model.StateOK
		if n := 2 + demoHash(d.ID)%9; g.name == "Updates" && n%2 == 0 {
			state, g.msg = model.StateInfo, fmt.Sprintf("%d Updates verfügbar", n)
			g.values = []model.Value{val("updates.pending", "", "", float64(n)), val("updates.security", "", "", 0)}
		}
		out.Checks = append(out.Checks, model.CheckDetail{Key: demoKey(g.name), Name: g.name, Group: g.group, State: state, Message: g.msg, Since: ts - int64(demoHash(d.ID, g.name)%(20*86400)), Facts: g.facts, Values: g.values})
	}
	demoRules(&out)
	return out
}

// demoRules gives the checks what the settings of a customer would: some only watched, some
// hidden, and the thresholds in effect.
func demoRules(d *model.DeviceDetail) {
	defaults := map[string]model.Threshold{}
	for _, t := range model.DefaultThresholds() {
		defaults[t.Metric] = t
	}
	seen := map[string]bool{}
	for i := range d.Checks {
		k := &d.Checks[i]
		switch k.Name {
		case "Druckwarteschlange", "Dienst Druckwarteschlange", "Lüfter", "VM 106":
			if k.State == "ok" {
				k.Mode = "quiet"
			}
		case "Dienst Benutzerprofildienst":
			k.Mode = "new"
		}
		if k.State != "ok" && k.State != model.StateInfo {
			k.Reason = k.Message
		}
		for _, v := range k.Values {
			if t, ok := defaults[v.Name]; ok && !seen[v.Name] {
				seen[v.Name] = true
				d.Limits = append(d.Limits, model.Limit{Threshold: t, Source: model.LimitDefault})
			}
		}
	}
	if d.Type == "agent" {
		d.Hidden = []model.HiddenCheck{{Key: "svc:Xbox Live-Authentifizierung", Name: "Dienst Xbox Live-Authentifizierung", Group: "Dienste"}}
	}
}

func demoDetails(s model.Summary, ts int64) []model.DeviceDetail {
	out := make([]model.DeviceDetail, 0, len(s.Devices))
	for _, d := range s.Devices {
		out = append(out, demoDetail(d, s.Alerts, ts))
	}
	return out
}

// demoPast fills the charts of the simulated customers, in the background: it takes seconds.
func (c *Core) demoPast(ctx context.Context) {
	if c.Opt.Metrics == nil {
		return
	}
	type job struct {
		id string
		s  model.Summary
	}
	var jobs []job
	c.mu.Lock()
	for id, st := range c.st {
		if st.Summary != nil {
			jobs = append(jobs, job{id, *st.Summary})
		}
	}
	c.mu.Unlock()
	go func() {
		for _, j := range jobs {
			if ctx.Err() != nil {
				return
			}
			at := func(ts int64) []model.DeviceDetail { return demoDetails(j.s, ts) }
			if err := c.Opt.Metrics.Backfill(ctx, j.id, j.s.Time, demoHistoryDays, at); err != nil && ctx.Err() == nil {
				log.Printf("demo values: %v", err)
			}
		}
	}()
}
