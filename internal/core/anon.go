package core

import (
	"cmp"
	"fmt"
	"regexp"
	"slices"
	"strings"

	"pk95zentrale/internal/model"
	"pk95zentrale/internal/store"
)

// Anonymous dashboards show how customers are doing without telling who they are. Everything is
// replaced here on the server, so a TV never receives a name. Device names, addresses and
// messages often hold the customer's name or domain; they are therefore not cleaned but left
// out: only the kind of the device and of the check remain.

// anonName is how an instance is called on an anonymous dashboard.
func anonName(in model.Instance) string {
	if in.Alias != "" {
		return in.Alias
	}
	return fmt.Sprintf("Kunde %d", in.Number)
}

var anonTypes = map[string]string{
	"proxmox": "Proxmox VE", "agent": "Server", "snmp": "Netzwerkgerät", "nut": "USV", "net": "Dienst", "veeam": "Veeam",
	"pbs": "Backup-Server", "redfish": "Hardware", "m365": "Microsoft 365", "unifi": "UniFi", "opnsense": "Firewall",
}

func anonType(typ string) string {
	if s, ok := anonTypes[typ]; ok {
		return s
	}
	return "Gerät"
}

// anonChecks names a check by the part of its key before the colon.
var anonChecks = map[string]string{
	"cpu": "CPU", "mem": "Arbeitsspeicher", "swap": "Auslagerung", "disk": "Festplatte", "smart": "Festplatte", "svc": "Dienst",
	"services": "Dienste", "systemd": "Dienste", "updates": "Updates", "system": "System", "ev": "Systemprotokoll",
	"eventlog": "Systemprotokoll", "snmp": "Netzwerkgerät", "if": "Netzwerkport", "net": "Netzwerk-Check", "nut": "USV",
	"pve": "Proxmox VE", "pbs": "Backup-Server", "veeam": "Datensicherung", "backup": "Datensicherung", "m365": "Microsoft 365",
	"unifi": "UniFi", "opn": "Firewall", "vpn": "VPN", "rf": "Hardware", "ad": "Active Directory", "mssql": "Datenbank",
	"hv": "Hyper-V", "av": "Virenschutz", "docker": "Container",
}

func anonCheck(key string) string {
	k, _, _ := strings.Cut(key, ":")
	if s, ok := anonChecks[k]; ok {
		return s
	}
	return "Check"
}

// anonDevices numbers the devices of an instance per kind ("Server 2"), by their ID so that
// the numbers stay when names or states change.
func anonDevices(devs []model.DeviceSummary) map[string]string {
	list := slices.Clone(devs)
	slices.SortFunc(list, func(a, b model.DeviceSummary) int { return cmp.Compare(a.ID, b.ID) })
	n, out := map[string]int{}, map[string]string{}
	for _, d := range list {
		t := anonType(d.Type)
		n[t]++
		out[d.ID] = fmt.Sprintf("%s %d", t, n[t])
	}
	return out
}

// reachTitles are the events about the connection to a customer; "Instanz" is from older versions.
var reachTitles = map[string]string{
	"Kunde nicht erreichbar": "Kunde nicht erreichbar", "Instanz nicht erreichbar": "Kunde nicht erreichbar",
	titleBack: titleBack, "Instanz wieder erreichbar": titleBack,
}

const titleBack = "Kunde wieder erreichbar"

// anonEvent keeps of an event only what happened; ok is false for texts it does not know. Titles
// of alerts hold names of devices and checks, whatever else they look like: "Warnung: srv ·
// Netzlaufwerk nicht erreichbar". So nothing of a title is passed on unless all of it is known.
func anonEvent(e store.Event) (string, bool) {
	switch {
	case strings.HasPrefix(e.Title, "Kritisch: "):
		return "Kritischer Alarm", true
	case strings.HasPrefix(e.Title, "Warnung: "):
		return "Warnung", true
	case strings.HasPrefix(e.Title, "Wieder OK: "):
		return "Alarm beendet", true
	}
	if s, ok := reachTitles[e.Title]; ok {
		return s, true
	}
	for _, w := range stateWords {
		if e.Title == "Zustand: "+w {
			return e.Title, true
		}
	}
	return "", false
}

var legalForm = regexp.MustCompile(`(?i)[\s,]+(gmbh( & co\.? kgaa| & co\.? kg)?|ggmbh|ag|kg|ohg|ug( \(haftungsbeschränkt\))?|gbr|e\.? ?k\.?|e\.? ?v\.?|se|mbh|partg( mbb)?)\.?$`)

// scrubber replaces the names of the customers in texts written by the user (names of
// dashboards, titles, text tiles), also without their legal form.
func scrubber(list []customer) func(string) string {
	alias := map[string]string{}
	var names []string
	add := func(name, as string, least int) {
		name = strings.TrimSpace(name)
		k := strings.ToLower(name)
		if len([]rune(name)) < least || alias[k] != "" {
			return
		}
		alias[k] = as
		names = append(names, name)
	}
	for _, cu := range list {
		as := anonName(cu.in)
		full := []string{cu.in.Name}
		if cu.st.Summary != nil {
			full = append(full, cu.st.Summary.Instance)
		}
		for _, n := range full {
			add(n, as, 2)
			add(legalForm.ReplaceAllString(strings.TrimSpace(n), ""), as, 4)
		}
	}
	if len(names) == 0 {
		return func(s string) string { return s }
	}
	// the longest first: "Muster GmbH" before "Muster"
	slices.SortStableFunc(names, func(a, b string) int { return cmp.Compare(len(b), len(a)) })
	for i, n := range names {
		names[i] = regexp.QuoteMeta(n)
	}
	re := regexp.MustCompile(`(?i)` + strings.Join(names, "|"))
	return func(s string) string {
		return re.ReplaceAllStringFunc(s, func(m string) string {
			if a := alias[strings.ToLower(m)]; a != "" {
				return a
			}
			return "Kunde"
		})
	}
}

// PublicName is a name given by a user as it may leave the server for an anonymous screen.
func (c *Core) PublicName(s string) string {
	_, all := c.customers(Board{})
	return scrubber(all)(s)
}
