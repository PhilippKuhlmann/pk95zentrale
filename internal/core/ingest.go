package core

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"sort"
	"strings"
	"time"

	"pk95zentrale/internal/model"
	"pk95zentrale/internal/store"
)

// MaxSummary bounds a summary (push body and pull answer).
const MaxSummary = 16 << 20

// Bounds of the lists in a summary: an entry of three bytes ("{},") takes a hundred times as much
// memory once decoded. A container sends at most 15 MiB of details, with 40 bytes and more for
// every entry, so it cannot get near maxEntries.
const (
	maxEntries = 500_000 // in all lists together
	maxTopList = 20_000  // in each list of the summary itself: devices, alerts, details
	maxNesting = 32
)

// ErrTooLarge: a summary has more entries than any container sends.
var ErrTooLarge = errors.New("Zusammenfassung zu groß.")

// DecodeSummary decodes JSON from a container. The entries are counted before anything is
// allocated for them.
func DecodeSummary(b []byte, v any) error {
	if !boundedLists(b) {
		return ErrTooLarge
	}
	return json.Unmarshal(b, v)
}

// boundedLists counts the entries of all lists in b. Whether b is valid is left to the decoder.
func boundedLists(b []byte) bool {
	type level struct {
		list bool
		n    int
	}
	stack, total := make([]level, 0, maxNesting), 0
	for i := 0; i < len(b); i++ {
		ch := b[i]
		if ch <= ' ' || ch == ':' {
			continue
		}
		if ch == ']' || ch == '}' {
			stack = stack[:max(len(stack)-1, 0)]
			continue
		}
		if top := len(stack) - 1; top >= 0 && stack[top].list && (ch == ',' || stack[top].n == 0) {
			stack[top].n++
			total++
			if total > maxEntries || (len(stack) == 2 && stack[top].n > maxTopList) {
				return false
			}
		}
		switch ch {
		case '[', '{':
			if len(stack) == maxNesting {
				return false
			}
			stack = append(stack, level{list: ch == '['})
		case '"':
			for i++; i < len(b) && b[i] != '"'; i++ {
				if b[i] == '\\' {
					i++
				}
			}
		}
	}
	return true
}

// ValidateSummary checks a summary from a container before it is stored.
func ValidateSummary(s *model.Summary) error {
	if s.Counts == nil && s.Devices == nil && s.State == "" {
		return errors.New("Keine Zusammenfassung von PK95 Monitoring (state, counts und devices fehlen).")
	}
	if len(s.Devices) > maxTopList || len(s.Alerts) > maxTopList || len(s.Details) > maxTopList {
		return ErrTooLarge
	}
	if len([]rune(s.Instance)) > 200 {
		s.Instance = string([]rune(s.Instance)[:200])
	}
	if s.URL != "" && !validHTTPURL(s.URL) {
		s.URL = ""
	}
	// Nobody was told about these yet, and nobody will be if they end soon.
	s.Alerts = slices.DeleteFunc(slices.Clone(s.Alerts), func(a model.Alert) bool { return a.Held })
	return nil
}

// Ingest takes a summary of an instance (push or pull): status, state, alert mirror,
// events and notifications.
func (c *Core) Ingest(id string, s model.Summary, remoteIP string) error {
	if err := ValidateSummary(&s); err != nil {
		return err
	}
	now := c.Now().Unix()
	c.mu.Lock()
	in, ok := c.inst[id]
	if !ok {
		c.mu.Unlock()
		return store.ErrNotFound
	}
	st := c.st[id]
	first := st.Summaries == 0
	if in.Name == "" && s.Instance != "" {
		in.Name = s.Instance
		c.inst[id] = in
		if err := c.St.Put(kindInstance, id, in); err != nil {
			c.mu.Unlock()
			return err
		}
	}
	details := s.Details
	s.Details = nil // kept apart from the state, see details.go
	st.Summary = &s
	st.LastSeen, st.Summaries, st.Error = now, st.Summaries+1, ""
	if remoteIP != "" {
		st.RemoteIP = remoteIP
	}
	c.setStateLocked(in, st, normState(s.State), "")
	c.saveLocked(st)
	name := displayName(in, st)
	quiet := !in.Enabled || in.NoAlerts || inMaintenance(in, now)
	c.mu.Unlock()
	// Last, whatever happens before: writing them may wait for those of other customers, and no
	// alert may wait for that.
	defer c.takeDetails(id, details, now)

	opened, closed, err := c.St.SyncAlerts(id, s.Alerts, now)
	if err != nil {
		return err
	}
	if first {
		c.Event("info", name, "Erste Zusammenfassung empfangen", fmt.Sprintf("%d Geräte, %d aktive Alarme, PK95 Monitoring %s.",
			len(s.Devices), len(s.Alerts), orDash(s.Version)), id, false)
		return nil
	}
	fwd := c.Settings().Alerts.Forward
	for _, a := range opened {
		sev := map[string]string{"crit": "critical"}[a.Severity]
		if sev == "" {
			sev = "warning"
		}
		want := !quiet && (fwd == "all" || (fwd == "crit" && a.Severity == "crit"))
		c.eventAbout(alertRef(a), false, sev, name, alertTitle(a), a.Message, want, sev)
	}
	for _, a := range closed {
		gate := map[string]string{"crit": "critical"}[a.Severity]
		if gate == "" {
			gate = "warning"
		}
		want := !quiet && (fwd == "all" || (fwd == "crit" && a.Severity == "crit"))
		c.eventAbout(alertRef(a), true, "info", name, "Wieder OK: "+alertSubject(a), "", want, gate)
	}
	return nil
}

func alertSubject(a store.Alert) string {
	if a.CheckName == "" {
		return a.DeviceName
	}
	return a.DeviceName + " · " + a.CheckName
}

func alertTitle(a store.Alert) string {
	if a.Severity == "crit" {
		return "Kritisch: " + alertSubject(a)
	}
	return "Warnung: " + alertSubject(a)
}

func orDash(s string) string {
	if s == "" {
		return "—"
	}
	return s
}

// ---- pull ----

// pull fetches the summary of a pull instance and ingests it; a failure is stored as the
// instance's error and – before the first summary or when the last one is stale – makes it
// offline.
func (c *Core) pull(ctx context.Context, in model.Instance) {
	defer func() {
		c.mu.Lock()
		delete(c.pulling, in.ID)
		c.mu.Unlock()
	}()
	c.mu.Lock()
	if st := c.st[in.ID]; st != nil {
		st.LastTry = c.Now().Unix()
	}
	c.mu.Unlock()
	pctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	s, _, err := c.fetchSummary(pctx, in, c.WantsDetails())
	if ctx.Err() != nil {
		return
	}
	if err == nil {
		if err = c.Ingest(in.ID, s, ""); err == nil {
			return
		}
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	st := c.st[in.ID]
	if st == nil {
		return
	}
	st.Error = err.Error()
	// After a start the line of the Zentrale itself may not be up yet, see Tick.
	if st.LastSeen == 0 || c.Now().Unix()-max(st.LastSeen, c.Started) > staleAfter(in) {
		c.setStateLocked(in, st, model.StateOffline, st.Error)
	}
	c.saveLocked(st)
}

// CertInfo describes the certificate a container presented.
type CertInfo struct {
	Fingerprint string `json:"fingerprint"` // SHA-256, AA:BB:…
	Trusted     bool   `json:"trusted"`     // verifies against the system CAs for the host name
	Subject     string `json:"subject"`
	NotAfter    int64  `json:"not_after"`
}

// client builds the HTTP client for a pull instance. The certificate is checked against
// the pinned fingerprint, else (unless Insecure) against the system CAs. cert receives the
// certificate seen (also when the check fails, so the UI can offer to pin it).
func client(in model.Instance, cert *CertInfo) *http.Client {
	tr := http.DefaultTransport.(*http.Transport).Clone()
	tr.TLSClientConfig = &tls.Config{
		MinVersion:         tls.VersionTLS12,
		InsecureSkipVerify: true, // verified in VerifyConnection below
		VerifyConnection: func(cs tls.ConnectionState) error {
			if len(cs.PeerCertificates) == 0 {
				return errors.New("Kein Zertifikat erhalten.")
			}
			leaf := cs.PeerCertificates[0]
			sum := sha256.Sum256(leaf.Raw)
			fp := NormalizeFingerprint(fmt.Sprintf("%x", sum))
			inter := x509.NewCertPool()
			for _, x := range cs.PeerCertificates[1:] {
				inter.AddCert(x)
			}
			_, verr := leaf.Verify(x509.VerifyOptions{DNSName: cs.ServerName, Intermediates: inter})
			if cert != nil {
				*cert = CertInfo{Fingerprint: fp, Trusted: verr == nil, Subject: leaf.Subject.CommonName, NotAfter: leaf.NotAfter.Unix()}
			}
			switch {
			case in.Fingerprint != "":
				if NormalizeFingerprint(in.Fingerprint) != fp {
					return fmt.Errorf("Zertifikat passt nicht zum hinterlegten Fingerabdruck (erhalten: %s).", fp)
				}
			case in.Insecure:
			case verr != nil:
				return errors.New("Zertifikat ist nicht vertrauenswürdig (selbst signiert?). Fingerabdruck übernehmen oder eigenes Zertifikat verwenden.")
			}
			return nil
		},
	}
	tr.ResponseHeaderTimeout = 20 * time.Second
	return &http.Client{Transport: tr, Timeout: 30 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

// apiGet calls an endpoint of the container's external API and decodes the JSON answer.
func apiGet(ctx context.Context, in model.Instance, path string, v any, cert *CertInfo) error {
	u := strings.TrimRight(in.URL, "/") + path
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return fmt.Errorf("Ungültige Adresse: %v", err)
	}
	req.Header.Set("Authorization", "Bearer "+in.APIToken)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "PK95-Zentrale")
	res, err := client(in, cert).Do(req)
	if err != nil {
		return friendlyNetErr(err)
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, MaxSummary+1))
	if err != nil {
		return fmt.Errorf("Antwort unvollständig: %v", err)
	}
	if len(body) > MaxSummary {
		return errors.New("Antwort zu groß.")
	}
	if res.StatusCode != http.StatusOK {
		var e struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(body, &e)
		switch res.StatusCode {
		case http.StatusUnauthorized:
			return errors.New("API-Token wird abgelehnt (HTTP 401). Token im Container prüfen oder neu erstellen.")
		case http.StatusNotFound:
			return errors.New("Keine PK95-Monitoring-API unter dieser Adresse (HTTP 404). Basisadresse ohne /api angeben.")
		case http.StatusTooManyRequests:
			return errors.New("Container meldet zu viele Anfragen (HTTP 429). Intervall erhöhen.")
		}
		if e.Error != "" {
			return fmt.Errorf("HTTP %d: %s", res.StatusCode, e.Error)
		}
		return fmt.Errorf("Container antwortet mit HTTP %d.", res.StatusCode)
	}
	if err := DecodeSummary(body, v); errors.Is(err, ErrTooLarge) {
		return errors.New("Antwort zu groß.")
	} else if err != nil {
		return errors.New("Antwort ist kein JSON von PK95 Monitoring.")
	}
	return nil
}

func friendlyNetErr(err error) error {
	var ue *url.Error
	if errors.As(err, &ue) {
		err = ue.Err
	}
	msg := err.Error()
	switch {
	case errors.Is(err, context.DeadlineExceeded) || strings.Contains(msg, "Client.Timeout") || strings.Contains(msg, "timeout"):
		return errors.New("Zeitüberschreitung – Container nicht erreichbar.")
	case strings.Contains(msg, "connection refused"):
		return errors.New("Verbindung abgelehnt – läuft der Container, stimmt der Port?")
	case strings.Contains(msg, "no such host"):
		return errors.New("Hostname unbekannt (DNS).")
	case strings.Contains(msg, "server gave HTTP response to HTTPS client"):
		return errors.New("Der Container spricht HTTP, nicht HTTPS – Adresse mit http:// angeben.")
	}
	return fmt.Errorf("Container nicht erreichbar: %s", msg)
}

// fetchSummary fetches GET /api/v1/summary of a pull instance, with all checks and values when
// details is set (older containers ignore that).
func (c *Core) fetchSummary(ctx context.Context, in model.Instance, details bool) (model.Summary, CertInfo, error) {
	var s model.Summary
	var cert CertInfo
	path := "/api/v1/summary"
	if details {
		path += "?details=1"
	}
	if err := c.get(ctx, in, path, &s, &cert); err != nil {
		return s, cert, err
	}
	return s, cert, ValidateSummary(&s)
}

// ProbeResult is the answer of "Verbindung testen".
type ProbeResult struct {
	OK       bool      `json:"ok"`
	Error    string    `json:"error,omitempty"`
	Cert     *CertInfo `json:"cert,omitempty"` // only for https
	Instance string    `json:"instance,omitempty"`
	Version  string    `json:"version,omitempty"`
	State    string    `json:"state,omitempty"`
	Devices  int       `json:"devices"`
	Alerts   int       `json:"alerts"`
}

// Probe tests the connection settings of a pull instance (unsaved form values; an empty
// API token is taken from the stored instance id).
func (c *Core) Probe(ctx context.Context, in model.Instance) ProbeResult {
	in.URL = strings.TrimRight(strings.TrimSpace(in.URL), "/")
	if in.APIToken == "" && in.ID != "" {
		if old, err := c.Instance(in.ID); err == nil {
			in.APIToken = old.APIToken
		}
	}
	if in.Fingerprint != "" {
		in.Fingerprint = NormalizeFingerprint(in.Fingerprint)
	}
	if !validHTTPURL(in.URL) {
		return ProbeResult{Error: "Adresse mit https:// angeben."}
	}
	s, cert, err := c.fetchSummary(ctx, in, false)
	r := ProbeResult{}
	if cert.Fingerprint != "" {
		r.Cert = &cert
	}
	if err != nil {
		r.Error = err.Error()
		return r
	}
	r.OK, r.Instance, r.Version, r.State, r.Devices, r.Alerts = true, s.Instance, s.Version, s.State, len(s.Devices), len(s.Alerts)
	return r
}

// PullNow fetches a pull instance at once (button "Jetzt abrufen").
func (c *Core) PullNow(ctx context.Context, id string) error {
	in, err := c.Instance(id)
	if err != nil {
		return err
	}
	if in.Mode != model.ModePull {
		return errors.New("Bei Push meldet sich der Container selbst.")
	}
	c.mu.Lock()
	if c.pulling[id] {
		c.mu.Unlock()
		return errors.New("Abruf läuft bereits.")
	}
	c.pulling[id] = true
	c.mu.Unlock()
	c.pull(ctx, in)
	c.mu.Lock()
	defer c.mu.Unlock()
	if st := c.st[id]; st != nil && st.Error != "" {
		return errors.New(st.Error)
	}
	return nil
}

// ---- views ----

// Row is one instance in lists.
type Row struct {
	ID               string         `json:"id"`
	Name             string         `json:"name"`
	Group            string         `json:"group"`
	Mode             string         `json:"mode"`
	Interval         int            `json:"interval"`
	Enabled          bool           `json:"enabled"`
	NoAlerts         bool           `json:"no_alerts"`
	MaintenanceUntil int64          `json:"maintenance_until"`
	State            string         `json:"state"` // effective
	Raw              string         `json:"raw"`   // reported/derived state without disabled/maintenance
	Since            int64          `json:"since"`
	LastSeen         int64          `json:"last_seen"`
	Error            string         `json:"error"`
	Remote           string         `json:"remote"` // instance name in the container
	Version          string         `json:"version"`
	URL              string         `json:"url"` // web UI of the container
	Counts           map[string]int `json:"counts"`
	Devices          int            `json:"devices"`
	Alerts           int            `json:"alerts"` // active alerts
	Crit             int            `json:"crit"`   // active crit alerts
	Acked            int            `json:"acked"`  // active acknowledged alerts
	Problems         []string       `json:"problems"`
	StaleAfter       int64          `json:"stale_after"`
	Number           int            `json:"number"`
	Alias            string         `json:"alias"`
	Thresholds       PolicyStatus   `json:"thresholds"`
	// Of the last 30 days, only with Core.AddStats.
	Avail30  *float64 `json:"avail_30d,omitempty"`
	Alerts30 *int     `json:"alerts_30d,omitempty"`
}

func (c *Core) rowLocked(id string, now int64) Row {
	in, st := c.inst[id], c.st[id]
	r := Row{ID: id, Name: displayName(in, st), Group: in.Group, Mode: in.Mode, Interval: in.Interval, Enabled: in.Enabled,
		NoAlerts: in.NoAlerts, MaintenanceUntil: in.MaintenanceUntil, State: EffectiveState(in, st, now), Raw: st.State,
		Since: st.Since, LastSeen: st.LastSeen, Error: st.Error, Counts: map[string]int{}, Problems: []string{}, StaleAfter: staleAfter(in), Number: in.Number, Alias: in.Alias, Thresholds: c.policyStatus(in, st)}
	if in.Mode == model.ModePull {
		r.URL = in.URL
	}
	if s := st.Summary; s != nil {
		r.Remote, r.Version = s.Instance, s.Version
		if s.URL != "" {
			r.URL = s.URL
		}
		for k, v := range s.Counts {
			r.Counts[k] = v
		}
		r.Devices = len(s.Devices)
		for _, a := range s.Alerts {
			r.Alerts++
			if a.AckedBy != "" {
				r.Acked++
			} else if a.Severity == "crit" {
				r.Crit++
			}
		}
		bad := make([]model.DeviceSummary, 0)
		for _, d := range s.Devices {
			if d.Enabled && !d.Maintenance && (d.State == model.StateCrit || d.State == model.StateWarn) {
				bad = append(bad, d)
			}
		}
		sort.SliceStable(bad, func(i, j int) bool { return bad[i].State == model.StateCrit && bad[j].State != model.StateCrit })
		for i, d := range bad {
			if i == 5 {
				r.Problems = append(r.Problems, fmt.Sprintf("und %d weitere", len(bad)-5))
				break
			}
			msg := d.Name
			if d.Message != "" {
				msg += ": " + d.Message
			}
			r.Problems = append(r.Problems, msg)
		}
	}
	return r
}

// Rows lists all instances, sorted by name.
func (c *Core) Rows() []Row {
	now := c.Now().Unix()
	c.mu.Lock()
	defer c.mu.Unlock()
	out := make([]Row, 0, len(c.inst))
	for _, id := range c.sortedIDsLocked() {
		out = append(out, c.rowLocked(id, now))
	}
	return out
}

// Row returns one instance row.
func (c *Core) Row(id string) (Row, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if _, ok := c.inst[id]; !ok {
		return Row{}, store.ErrNotFound
	}
	return c.rowLocked(id, c.Now().Unix()), nil
}

// Status returns a copy of the status of an instance (with its last summary).
func (c *Core) Status(id string) (model.InstanceStatus, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	st, ok := c.st[id]
	if !ok {
		return model.InstanceStatus{}, store.ErrNotFound
	}
	return *st, nil
}

// DeviceRow is a device of any instance (page "Geräte").
type DeviceRow struct {
	model.DeviceSummary
	InstanceID    string `json:"instance_id"`
	InstanceName  string `json:"instance_name"`
	InstanceState string `json:"instance_state"`
	Pull          bool   `json:"pull"` // checks can be fetched through the Zentrale
}

// Devices lists the devices of all enabled instances (from their last summaries).
func (c *Core) Devices() []DeviceRow {
	now := c.Now().Unix()
	c.mu.Lock()
	defer c.mu.Unlock()
	out := []DeviceRow{}
	for _, id := range c.sortedIDsLocked() {
		in, st := c.inst[id], c.st[id]
		if !in.Enabled || st.Summary == nil {
			continue
		}
		name, state := displayName(in, st), EffectiveState(in, st, now)
		for _, d := range st.Summary.Devices {
			out = append(out, DeviceRow{DeviceSummary: d, InstanceID: id, InstanceName: name, InstanceState: state, Pull: in.Mode == model.ModePull})
		}
	}
	return out
}

// Overview is the dashboard.
type Overview struct {
	Counts    map[string]int `json:"counts"`  // instances per effective state
	Devices   map[string]int `json:"devices"` // devices of all instances per state
	Instances []Row          `json:"instances"`
	Alerts    []AlertRow     `json:"alerts"`
	Events    []store.Event  `json:"events"`
	Groups    []string       `json:"groups"`
}

// AlertRow is a mirrored alert with the name of its instance.
type AlertRow struct {
	store.Alert
	InstanceName string `json:"instance_name"`
	Pull         bool   `json:"pull"`
}

// Overview builds the dashboard.
func (c *Core) Overview(ctx context.Context) (Overview, error) {
	rows := c.Rows()
	ov := Overview{Counts: map[string]int{}, Devices: map[string]int{}, Instances: rows, Groups: []string{}}
	groups := map[string]bool{}
	for _, r := range rows {
		ov.Counts[r.State]++
		if r.Enabled {
			for k, v := range r.Counts {
				ov.Devices[k] += v
			}
		}
		if r.Group != "" && !groups[r.Group] {
			groups[r.Group] = true
			ov.Groups = append(ov.Groups, r.Group)
		}
	}
	sort.Strings(ov.Groups)
	var err error
	if ov.Alerts, err = c.ActiveAlerts(ctx); err != nil {
		return ov, err
	}
	if ov.Events, err = c.St.Events(ctx, store.EventQuery{Limit: 10}); err != nil {
		return ov, err
	}
	return ov, nil
}

// AlertRows adds the instance names to mirrored alerts and drops those of disabled or
// deleted instances.
func (c *Core) AlertRows(list []store.Alert, keepDisabled bool) []AlertRow {
	c.mu.Lock()
	defer c.mu.Unlock()
	out := make([]AlertRow, 0, len(list))
	for _, a := range list {
		in, ok := c.inst[a.InstanceID]
		if !ok || (!in.Enabled && !keepDisabled) {
			continue
		}
		out = append(out, AlertRow{Alert: a, InstanceName: displayName(in, c.st[a.InstanceID]), Pull: in.Mode == model.ModePull})
	}
	return out
}

// ActiveAlerts lists the open alerts of all enabled instances.
func (c *Core) ActiveAlerts(ctx context.Context) ([]AlertRow, error) {
	list, err := c.St.ActiveAlerts(ctx)
	if err != nil {
		return nil, err
	}
	return c.AlertRows(list, false), nil
}

// Segment is a stretch of time in one state (state bar of an instance).
type Segment struct {
	From  int64  `json:"from"`
	To    int64  `json:"to"`
	State string `json:"state"`
}

// Timeline returns the state segments of an instance since from (now = end).
func (c *Core) Timeline(ctx context.Context, id string, from int64) ([]Segment, error) {
	pts, err := c.St.History(ctx, id, from)
	if err != nil {
		return nil, err
	}
	now := c.Now().Unix()
	out := []Segment{}
	for i, p := range pts {
		end := now
		if i+1 < len(pts) {
			end = pts[i+1].TS
		}
		start := max(p.TS, from)
		if end <= start {
			continue
		}
		if n := len(out); n > 0 && out[n-1].State == p.State {
			out[n-1].To = end
			continue
		}
		out = append(out, Segment{From: start, To: end, State: p.State})
	}
	return out, nil
}

// Availability is the share of time (0–100) an instance reported (not offline) since from;
// -1 without data.
func Availability(segs []Segment) float64 {
	var total, off int64
	for _, s := range segs {
		d := s.To - s.From
		if s.State == model.StateNew {
			continue
		}
		total += d
		if s.State == model.StateOffline {
			off += d
		}
	}
	if total == 0 {
		return -1
	}
	return 100 * float64(total-off) / float64(total)
}
