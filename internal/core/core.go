// Package core is the engine of the Zentrale: it keeps the instances (PK95 Monitoring
// containers), takes their pushed summaries, fetches the summaries of pull instances,
// detects instances that stopped reporting, mirrors their alerts, writes events and sends
// notifications.
package core

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"net/url"
	"slices"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"pk95zentrale/internal/metrics"
	"pk95zentrale/internal/model"
	"pk95zentrale/internal/notify"
	"pk95zentrale/internal/store"
)

const (
	kindInstance  = "instance"
	notifyTimeout = 60 * time.Second
	// PushTokenPrefix starts every push token the Zentrale hands out.
	PushTokenPrefix = "pk95z_"
	maxGroupLen     = 60
)

// Options configure the engine (from the environment, see README).
type Options struct {
	Version   string
	DataDir   string
	PublicURL string // PK95ZEN_PUBLIC_URL (wins over the setting when not empty)
	Name      string // PK95ZEN_NAME (wins over the setting when not empty)
	Demo      bool
	// PublicDemo (PK95_DEMO): read-only sample data for visitors, no connection to the outside.
	PublicDemo bool
	// Metrics keeps the checks and values of the devices (nil: the Zentrale does not ask for them).
	Metrics *metrics.DB
}

// GeneralSettings are the "Allgemein" settings.
type GeneralSettings struct {
	Name          string `json:"name"`           // name of the Zentrale (top bar, notifications)
	PublicURL     string `json:"public_url"`     // address the containers push to
	RetentionDays int    `json:"retention_days"` // history, ended alerts and events (default 90)
}

// AlertSettings decide what the Zentrale notifies about. The containers notify their own
// recipients; the Zentrale adds what only it can see (a container that went silent) and
// optionally forwards the containers' alerts to one place.
type AlertSettings struct {
	Offline bool   `json:"offline"` // instance does not report / cannot be reached (default on)
	Forward string `json:"forward"` // forward new alerts of the instances: "" (no), "crit", "all"
}

// Settings are all persisted settings. Secrets are returned in full by Settings(); the API
// redacts them.
type Settings struct {
	General GeneralSettings `json:"general"`
	Notify  notify.Settings `json:"notify"`
	Alerts  AlertSettings   `json:"alerts"`
	// Thresholds for all customers (see thresholds.go).
	Thresholds []model.Threshold `json:"thresholds"`
	Sessions   SessionSettings   `json:"sessions"`
	Heartbeat  HeartbeatSettings `json:"heartbeat"`
}

func defaultSettings() Settings {
	return Settings{General: GeneralSettings{RetentionDays: 90}, Notify: notify.Defaults(), Alerts: AlertSettings{Offline: true}, Thresholds: []model.Threshold{},
		Sessions: SessionSettings{IdleMinutes: 60, MaxHours: 12}, Heartbeat: HeartbeatSettings{Interval: 1}}
}

// Core is the engine.
type Core struct {
	St      *store.Store
	Opt     Options
	Started int64

	// Notify delivers a notification (default notify.Send); tests replace it.
	Notify func(ctx context.Context, s notify.Settings, m notify.Message) error
	// Now is the clock (default time.Now); tests replace it before Run.
	Now func() time.Time

	// get calls the external API of a pull instance (default apiGet); the public demo
	// answers from its simulation instead.
	get func(ctx context.Context, in model.Instance, path string, v any, cert *CertInfo) error

	smu      sync.RWMutex
	settings Settings
	out      outbox // messages not delivered yet (outbox.go)

	mu      sync.Mutex // guards inst, st, pulling
	inst    map[string]model.Instance
	st      map[string]*model.InstanceStatus
	pulling map[string]bool

	boardMu sync.Mutex // serializes SaveBoard (check of Rev and write)

	statMu sync.Mutex // guards stats
	stats  map[string]availStat

	limMu  sync.Mutex // guards limits
	limits map[string]deviceLimits

	notifyWG   sync.WaitGroup
	sentMu     sync.Mutex
	sent       map[string]chan struct{} // by instance: closed when its latest message is delivered (sentMu)
	notifyFail atomic.Bool
	pullWG     sync.WaitGroup

	running   sync.WaitGroup // backup and heartbeat in the background
	bak       serverBackupState
	beatMu    sync.Mutex // guards beat
	beat      heartbeat
	beatNext  time.Time   // Run goroutine only
	beatReset atomic.Bool // send with the next tick
	lastPrune time.Time
}

// New loads settings, instances and their last status.
func New(st *store.Store, opt Options) (*Core, error) {
	c := &Core{St: st, Opt: opt, Notify: notify.Send, Now: time.Now, get: apiGet, settings: defaultSettings(),
		inst: map[string]model.Instance{}, st: map[string]*model.InstanceStatus{}, pulling: map[string]bool{}, stats: map[string]availStat{}, limits: map[string]deviceLimits{}}
	c.Started = time.Now().Unix()
	if opt.PublicDemo {
		c.Notify, c.get = demoNoNotify, demoNoGet
	}
	if err := st.GetSetting("settings", &c.settings); err != nil {
		return nil, err
	}
	if err := c.loadOutbox(); err != nil {
		return nil, fmt.Errorf("outbox: %w", err)
	}
	list, err := store.List[model.Instance](st, kindInstance)
	if err != nil {
		return nil, err
	}
	sts, err := st.Statuses()
	if err != nil {
		return nil, err
	}
	for _, in := range list {
		c.inst[in.ID] = in
		s, ok := sts[in.ID]
		if !ok {
			s = model.InstanceStatus{ID: in.ID, State: model.StateNew, Since: in.Created}
		} else if s.State != model.StateNew {
			if err := st.EnsureHistory(in.ID, s.Since, s.State); err != nil {
				return nil, err
			}
		}
		c.st[in.ID] = &s
	}
	if err := c.numberInstances(list); err != nil {
		return nil, err
	}
	return c, nil
}

// numberInstances gives a number to instances from before there were any, oldest first.
func (c *Core) numberInstances(list []model.Instance) error {
	next := 1
	for _, in := range list {
		next = max(next, in.Number+1)
	}
	for _, in := range list {
		if in.Number > 0 {
			continue
		}
		in.Number = next
		next++
		if err := c.St.Put(kindInstance, in.ID, in); err != nil {
			return err
		}
		c.inst[in.ID] = in
	}
	return nil
}

// Run checks the instances every 15 seconds (pulls, offline detection) until ctx is done.
func (c *Core) Run(ctx context.Context) {
	t := time.NewTicker(15 * time.Second)
	defer t.Stop()
	tick := func() {
		c.Tick(ctx)
		c.heartbeatTick(ctx)
		c.serverBackupTick(ctx)
	}
	tick()
	for {
		select {
		case <-ctx.Done():
			c.pullWG.Wait()
			c.running.Wait()
			c.notifyWG.Wait()
			return
		case <-t.C:
			tick()
		}
	}
}

// Tick starts due pulls, marks silent instances offline and prunes old data once a day.
func (c *Core) Tick(ctx context.Context) {
	now := c.Now()
	c.mu.Lock()
	var due []model.Instance
	for id, in := range c.inst {
		st := c.st[id]
		if !in.Enabled {
			continue
		}
		c.reportMissedLocked(in, st, now.Unix())
		if in.Mode == model.ModePull && !c.pulling[id] && now.Unix()-st.LastTry >= int64(in.Interval*60)-5 {
			c.pulling[id] = true
			due = append(due, in)
		}
		// After a start (an update, a restored backup) everybody first gets the time to report.
		if st.LastSeen > 0 && now.Unix()-max(st.LastSeen, c.Started) > staleAfter(in) && st.State != model.StateOffline {
			c.setStateLocked(in, st, model.StateOffline, fmt.Sprintf("Seit %s keine Zusammenfassung mehr (erwartet alle %d Min.).",
				fmtAge(now.Unix()-st.LastSeen), in.Interval))
			c.saveLocked(st)
		}
	}
	c.mu.Unlock()
	for _, in := range due {
		c.pullWG.Add(1)
		go func(in model.Instance) {
			defer c.pullWG.Done()
			c.pull(ctx, in)
		}(in)
	}
	c.outboxTick(ctx)
	if now.Sub(c.lastPrune) > 24*time.Hour {
		c.lastPrune = now
		days := c.Settings().General.RetentionDays
		if err := c.St.Prune(time.Duration(days) * 24 * time.Hour); err != nil {
			log.Printf("prune: %v", err)
		}
		c.pruneMetrics()
		if err := c.St.PruneSessions(c.SessionLimits()); err != nil {
			log.Printf("prune sessions: %v", err)
		}
	}
}

// reportMissedLocked reports an outage that began in a maintenance window, once the window is
// over and the instance is still away. After a start of the Zentrale the instance first gets the
// time to send a summary: it may have come back meanwhile.
func (c *Core) reportMissedLocked(in model.Instance, st *model.InstanceStatus, now int64) {
	if !st.Unreported || inMaintenance(in, now) || now-c.Started <= staleAfter(in) {
		return
	}
	st.Unreported = false
	c.saveLocked(st)
	since := st.LastSeen
	if since == 0 {
		since = st.Since
	}
	body := "Ausfall während der Wartung, keine Zusammenfassung mehr seit " + time.Unix(since, 0).Format("02.01.2006 15:04") + "."
	if st.Error != "" {
		body += " " + st.Error
	}
	c.eventAsync("critical", displayName(in, st), "Kunde nicht erreichbar", body, in.ID, c.Settings().Alerts.Offline && !in.NoAlerts, "critical")
}

// staleAfter is how long an instance may stay silent before it counts as offline (seconds):
// three intervals, at least 5 minutes.
func staleAfter(in model.Instance) int64 {
	return int64(max(3*in.Interval, 5)) * 60
}

// ---- settings ----

// Settings returns a copy of the settings.
func (c *Core) Settings() Settings {
	c.smu.RLock()
	defer c.smu.RUnlock()
	s := c.settings
	s.Thresholds = append([]model.Threshold{}, s.Thresholds...)
	return s
}

// Name is the name of the Zentrale (environment wins over the setting).
func (c *Core) Name() string {
	if c.Opt.Name != "" {
		return c.Opt.Name
	}
	return c.Settings().General.Name
}

// PublicURL is the address of the Zentrale (environment wins over the setting).
func (c *Core) PublicURL() string {
	if c.Opt.PublicURL != "" {
		return strings.TrimRight(c.Opt.PublicURL, "/")
	}
	return c.Settings().General.PublicURL
}

func validHTTPURL(s string) bool {
	u, err := url.Parse(s)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Host != ""
}

// SaveSettings validates and stores the settings. Field errors are keyed like the JSON
// ("general.public_url", "notify.smtp_host"); with field errors nothing is stored. Empty
// secrets keep the stored ones.
func (c *Core) SaveSettings(s Settings) (map[string]string, error) {
	errs := map[string]string{}
	g := &s.General
	g.Name = strings.TrimSpace(g.Name)
	g.PublicURL = strings.TrimRight(strings.TrimSpace(g.PublicURL), "/")
	if len([]rune(g.Name)) > 100 {
		errs["general.name"] = "Höchstens 100 Zeichen."
	}
	if g.PublicURL != "" && !validHTTPURL(g.PublicURL) {
		errs["general.public_url"] = "Adresse mit http:// oder https:// angeben."
	}
	if g.RetentionDays == 0 {
		g.RetentionDays = 90
	}
	if g.RetentionDays < 7 || g.RetentionDays > 3650 {
		errs["general.retention_days"] = "Wert zwischen 7 und 3650 Tagen angeben."
	}
	if !slices.Contains([]string{"", "crit", "all"}, s.Alerts.Forward) {
		errs["alerts.forward"] = "Ungültige Auswahl."
	}

	if s.Thresholds == nil {
		s.Thresholds = []model.Threshold{}
	}
	validateThresholds(s.Thresholds, errs)
	validateSessions(s.Sessions, errs)
	hb := &s.Heartbeat
	hb.URL = strings.TrimSpace(hb.URL)
	if hb.Interval == 0 {
		hb.Interval = 1
	}
	if hb.Interval < 1 || hb.Interval > maxHeartbeat {
		errs["heartbeat.interval"] = fmt.Sprintf("Abstand zwischen 1 und %d Minuten.", maxHeartbeat)
	}
	if (hb.Enabled || hb.URL != "") && !validHTTPURL(hb.URL) {
		errs["heartbeat.url"] = "Adresse mit http:// oder https:// angeben."
	}

	n := &s.Notify
	if n.MinSeverity == "" {
		n.MinSeverity = "warning"
	}
	if !slices.Contains([]string{"info", "warning", "critical"}, n.MinSeverity) {
		errs["notify.min_severity"] = "Ungültige Stufe."
	}
	n.SMTPHost, n.MailFrom, n.MailTo = strings.TrimSpace(n.SMTPHost), strings.TrimSpace(n.MailFrom), strings.TrimSpace(n.MailTo)
	n.HookURL, n.TelegramChat = strings.TrimSpace(n.HookURL), strings.TrimSpace(n.TelegramChat)
	if n.SMTPPort == 0 {
		n.SMTPPort = 587
	}
	if n.SMTPPort < 1 || n.SMTPPort > 65535 {
		errs["notify.smtp_port"] = "Port zwischen 1 und 65535."
	}
	if n.SMTPSec == "" {
		n.SMTPSec = "starttls"
	}
	if !slices.Contains([]string{"starttls", "tls", "none"}, n.SMTPSec) {
		errs["notify.smtp_security"] = "Ungültige Verschlüsselung."
	}
	if n.MailEnabled {
		if n.SMTPHost == "" {
			errs["notify.smtp_host"] = "SMTP-Server angeben."
		}
		if n.MailFrom == "" {
			errs["notify.mail_from"] = "Absender angeben."
		}
		if n.MailTo == "" {
			errs["notify.mail_to"] = "Mindestens einen Empfänger angeben."
		}
	}
	if n.HookKind == "" {
		n.HookKind = "ntfy"
	}
	if !slices.Contains([]string{"ntfy", "gotify", "json"}, n.HookKind) {
		errs["notify.hook_kind"] = "Ungültige Art."
	}
	if n.HookEnabled && !validHTTPURL(n.HookURL) {
		errs["notify.hook_url"] = "Adresse mit http:// oder https:// angeben."
	}
	old := c.Settings()
	keepSecrets(n, old.Notify)
	if n.TelegramEnabled {
		if !notify.ValidTelegramToken(n.TelegramToken) {
			errs["notify.telegram_token"] = "Bot-Token von @BotFather angeben (Zahl:Zeichenfolge)."
		}
		if n.TelegramChat == "" {
			errs["notify.telegram_chat"] = "Chat-ID angeben oder ermitteln."
		}
	}
	if len(errs) > 0 {
		return errs, nil
	}
	if s.Sessions != old.Sessions {
		// what ended under the old limits must not come back under longer ones
		if err := c.St.PruneSessions(old.Sessions.limits()); err != nil {
			return nil, err
		}
	}
	if err := c.St.SetSetting("settings", s); err != nil {
		return nil, err
	}
	c.smu.Lock()
	c.settings = s
	c.smu.Unlock()
	if s.Heartbeat != old.Heartbeat {
		c.beatMu.Lock()
		c.beat = heartbeat{}
		c.beatMu.Unlock()
		c.beatReset.Store(true)
	}
	return nil, nil
}

func keepSecrets(n *notify.Settings, old notify.Settings) {
	if n.SMTPPass == "" {
		n.SMTPPass = old.SMTPPass
	}
	if n.HookToken == "" {
		n.HookToken = old.HookToken
	}
	if n.TelegramToken == "" {
		n.TelegramToken = old.TelegramToken
	}
}

// TestNotify sends a test message with the given (unsaved) settings; empty secrets come
// from the stored settings.
func (c *Core) TestNotify(ctx context.Context, s notify.Settings) error {
	keepSecrets(&s, c.Settings().Notify)
	if !channelsOn(s) {
		return errors.New("Kein Benachrichtigungsweg eingeschaltet.")
	}
	return c.Notify(ctx, s, c.message("info", "Zentrale", "Testnachricht",
		"Diese Testnachricht bestätigt, dass die Benachrichtigungen der Zentrale ankommen."))
}

// ---- instances ----

// Instance returns one instance.
func (c *Core) Instance(id string) (model.Instance, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	in, ok := c.inst[id]
	if !ok {
		return in, store.ErrNotFound
	}
	return in, nil
}

// NormalizeGroup trims the levels of a folder path ("Kunden / Nord" → "Kunden/Nord").
func NormalizeGroup(g string) string {
	var parts []string
	for _, p := range strings.Split(g, "/") {
		if p = strings.Join(strings.Fields(p), " "); p != "" {
			parts = append(parts, p)
		}
	}
	return strings.Join(parts, "/")
}

// NormalizeFingerprint turns "aa:bb…", "AABB…" or "SHA256 Fingerprint=AA:BB…" into AA:BB:… (""
// when it is not a SHA-256 fingerprint).
func NormalizeFingerprint(s string) string {
	s = strings.TrimSpace(s)
	if i := strings.LastIndex(s, "="); i >= 0 {
		s = s[i+1:]
	}
	h := strings.ToUpper(strings.NewReplacer(":", "", " ", "", "-", "").Replace(s))
	if len(h) != 64 {
		return ""
	}
	if _, err := hex.DecodeString(h); err != nil {
		return ""
	}
	parts := make([]string, 0, 32)
	for i := 0; i < 64; i += 2 {
		parts = append(parts, h[i:i+2])
	}
	return strings.Join(parts, ":")
}

func newID() string {
	const a = "abcdefghijklmnopqrstuvwxyz0123456789"
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	for i := range b {
		b[i] = a[int(b[i])%len(a)]
	}
	return string(b)
}

func newPushToken() string {
	b := make([]byte, 24)
	_, _ = rand.Read(b)
	return PushTokenPrefix + hex.EncodeToString(b)
}

// SaveInstance validates and stores an instance (in.ID == "" creates one). A new push
// instance gets a token, returned in plain once. An empty API token keeps the stored one.
func (c *Core) SaveInstance(in model.Instance) (model.Instance, string, map[string]string, error) {
	errs := map[string]string{}
	in.Name = strings.TrimSpace(in.Name)
	in.Group = NormalizeGroup(in.Group)
	in.Notes = strings.TrimSpace(in.Notes)
	in.Alias = strings.Join(strings.Fields(in.Alias), " ")
	in.URL = strings.TrimRight(strings.TrimSpace(in.URL), "/")
	in.APIToken = strings.TrimSpace(in.APIToken)
	if len([]rune(in.Name)) > 100 {
		errs["name"] = "Höchstens 100 Zeichen."
	}
	if len([]rune(in.Group)) > maxGroupLen {
		errs["group"] = fmt.Sprintf("Höchstens %d Zeichen.", maxGroupLen)
	}
	if len([]rune(in.Alias)) > 40 {
		errs["alias"] = "Höchstens 40 Zeichen."
	}
	if len([]rune(in.Notes)) > 2000 {
		errs["notes"] = "Höchstens 2000 Zeichen."
	}
	if in.Mode != model.ModePush && in.Mode != model.ModePull {
		errs["mode"] = "Push oder Abruf wählen."
	}
	if in.Interval == 0 {
		in.Interval = map[string]int{model.ModePush: 5, model.ModePull: 1}[in.Mode]
	}
	if in.Interval < 1 || in.Interval > 60 {
		errs["interval"] = "1 bis 60 Minuten."
	}
	c.mu.Lock()
	old, exists := c.inst[in.ID]
	c.mu.Unlock()
	if in.ID != "" && !exists {
		return in, "", nil, store.ErrNotFound
	}
	if in.APIToken == "" && exists {
		in.APIToken = old.APIToken
	}
	if in.Fingerprint != "" {
		fp := NormalizeFingerprint(in.Fingerprint)
		if fp == "" {
			errs["fingerprint"] = "SHA-256-Fingerabdruck (64 Hex-Zeichen, Doppelpunkte erlaubt)."
		}
		in.Fingerprint = fp
	}
	if in.Mode == model.ModePull {
		if !validHTTPURL(in.URL) {
			errs["url"] = "Adresse des Containers mit https:// angeben, z. B. https://monitor.kunde.example:8443."
		}
		if in.APIToken == "" {
			errs["api_token"] = "API-Token des Containers angeben (Einstellungen → Schnittstellen, beginnt mit pk95_)."
		} else if !strings.HasPrefix(in.APIToken, "pk95_") {
			errs["api_token"] = "API-Tokens von PK95 Monitoring beginnen mit pk95_."
		}
	}
	if in.Mode == model.ModePull && in.Name == "" && !exists {
		in.Name = hostOf(in.URL)
	}
	if len(errs) > 0 {
		return in, "", errs, nil
	}
	plain := ""
	now := c.Now().Unix()
	if exists {
		in.Created, in.TokenHash, in.TokenPrefix = old.Created, old.TokenHash, old.TokenPrefix
		in.Number, in.Thresholds, in.NoThresholds = old.Number, old.Thresholds, old.NoThresholds
	} else {
		in.ID, in.Created = newID(), now
	}
	if in.Mode == model.ModePush && in.TokenHash == "" {
		plain = newPushToken()
		in.TokenHash, in.TokenPrefix = store.HashToken(plain), plain[:12]
	}
	c.mu.Lock()
	if in.Number == 0 {
		for _, x := range c.inst {
			in.Number = max(in.Number, x.Number)
		}
		in.Number++
	}
	if err := c.St.Put(kindInstance, in.ID, in); err != nil {
		c.mu.Unlock()
		return in, "", nil, err
	}
	c.inst[in.ID] = in
	st := c.st[in.ID]
	if st == nil {
		st = &model.InstanceStatus{ID: in.ID, State: model.StateNew, Since: now}
		c.st[in.ID] = st
	}
	if exists && (old.Mode != in.Mode || old.URL != in.URL || old.APIToken != in.APIToken || old.Fingerprint != in.Fingerprint || old.Insecure != in.Insecure) {
		st.LastTry, st.Error = 0, "" // pull again at the next tick
	}
	c.mu.Unlock()
	if !exists {
		c.event("info", "Kunde", fmt.Sprintf("Kunde „%s“ angelegt", displayName(in, nil)), modeText(in), in.ID, false, "")
	}
	return in, plain, nil, nil
}

func hostOf(u string) string {
	p, err := url.Parse(u)
	if err != nil {
		return ""
	}
	return p.Hostname()
}

func modeText(in model.Instance) string {
	if in.Mode == model.ModePull {
		return fmt.Sprintf("Abruf von %s alle %d Min.", in.URL, in.Interval)
	}
	return fmt.Sprintf("Push vom Container alle %d Min.", in.Interval)
}

// RotateToken gives a push instance a new token (the old one stops working at once).
func (c *Core) RotateToken(id string) (string, error) {
	c.mu.Lock()
	in, ok := c.inst[id]
	c.mu.Unlock()
	if !ok {
		return "", store.ErrNotFound
	}
	if in.Mode != model.ModePush {
		return "", errors.New("Einen Token der Zentrale gibt es nur bei Push.")
	}
	plain := newPushToken()
	in.TokenHash, in.TokenPrefix = store.HashToken(plain), plain[:12]
	if err := c.St.Put(kindInstance, id, in); err != nil {
		return "", err
	}
	c.mu.Lock()
	c.inst[id] = in
	c.mu.Unlock()
	c.event("info", "Kunde", fmt.Sprintf("Neuer Push-Token für „%s“", c.nameOf(id)), "Der alte Token gilt nicht mehr – im Container eintragen.", id, false, "")
	return plain, nil
}

// DeleteInstance removes an instance with its status, history and alerts.
func (c *Core) DeleteInstance(id string) error {
	name := c.nameOf(id)
	c.mu.Lock()
	_, ok := c.inst[id]
	delete(c.inst, id)
	delete(c.st, id)
	c.mu.Unlock()
	if !ok {
		return store.ErrNotFound
	}
	if err := c.St.Delete(kindInstance, id); err != nil {
		return err
	}
	if err := c.St.DeleteInstanceData(id); err != nil {
		return err
	}
	if c.Opt.Metrics != nil {
		if err := c.Opt.Metrics.Delete(id); err != nil {
			return err
		}
	}
	c.event("info", "Kunde", fmt.Sprintf("Kunde „%s“ gelöscht", name), "", "", false, "")
	return nil
}

// SetMaintenance sets (until > now) or ends (until = 0) a maintenance window.
func (c *Core) SetMaintenance(id string, until int64) error {
	c.mu.Lock()
	in, ok := c.inst[id]
	if !ok {
		c.mu.Unlock()
		return store.ErrNotFound
	}
	in.MaintenanceUntil = until
	c.inst[id] = in
	c.mu.Unlock()
	if err := c.St.Put(kindInstance, id, in); err != nil {
		return err
	}
	if until > 0 {
		c.event("info", "Kunde", fmt.Sprintf("Wartung für „%s“", c.nameOf(id)), "Bis "+time.Unix(until, 0).Format("02.01.2006 15:04")+" keine Benachrichtigungen.", id, false, "")
	} else {
		c.event("info", "Kunde", fmt.Sprintf("Wartung für „%s“ beendet", c.nameOf(id)), "", id, false, "")
	}
	return nil
}

// PushInstance finds the push instance of a token (ErrNotFound when unknown).
func (c *Core) PushInstance(token string) (model.Instance, error) {
	if !strings.HasPrefix(token, PushTokenPrefix) {
		return model.Instance{}, store.ErrNotFound
	}
	h := store.HashToken(token)
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, in := range c.inst {
		if in.Mode == model.ModePush && in.TokenHash != "" && subtle.ConstantTimeCompare([]byte(in.TokenHash), []byte(h)) == 1 {
			return in, nil
		}
	}
	return model.Instance{}, store.ErrNotFound
}

// ---- state ----

func displayName(in model.Instance, st *model.InstanceStatus) string {
	if in.Name != "" {
		return in.Name
	}
	if st != nil && st.Summary != nil && st.Summary.Instance != "" {
		return st.Summary.Instance
	}
	return "Kunde " + in.ID
}

func (c *Core) nameOf(id string) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return displayName(c.inst[id], c.st[id])
}

// inMaintenance reports whether the instance is in a maintenance window at now.
func inMaintenance(in model.Instance, now int64) bool { return in.MaintenanceUntil > now }

// EffectiveState is the state shown: disabled and maintenance win over the reported state.
func EffectiveState(in model.Instance, st *model.InstanceStatus, now int64) string {
	switch {
	case !in.Enabled:
		return model.StateDisabled
	case inMaintenance(in, now):
		return model.StateMaintenance
	case st == nil:
		return model.StateNew
	}
	return st.State
}

// normState maps the container's state onto ok, warn, crit, unknown.
func normState(s string) string {
	switch s {
	case model.StateOK, model.StateWarn, model.StateCrit:
		return s
	}
	return model.StateUnknown
}

var stateWords = map[string]string{
	model.StateOK: "OK", model.StateWarn: "Warnung", model.StateCrit: "Kritisch", model.StateUnknown: "Unbekannt",
	model.StateOffline: "Nicht erreichbar", model.StateNew: "Neu",
}

// setStateLocked changes the state of an instance (c.mu held): history, event and – for
// offline and back online – a notification.
func (c *Core) setStateLocked(in model.Instance, st *model.InstanceStatus, state, reason string) {
	if st.State == state {
		return
	}
	prev := st.State
	now := c.Now().Unix()
	st.State, st.Since = state, now
	if err := c.St.AddHistory(in.ID, now, state); err != nil {
		log.Printf("history: %v", err)
	}
	name := displayName(in, st)
	if state == model.StateOffline {
		st.Unreported = inMaintenance(in, now)
	}
	quiet := !in.Enabled || in.NoAlerts || inMaintenance(in, now) || st.Unreported
	if state != model.StateOffline {
		st.Unreported = false // back before anybody was told
	}
	wantOffline := c.Settings().Alerts.Offline && !quiet
	switch {
	case state == model.StateOffline:
		c.eventAsync("critical", name, "Kunde nicht erreichbar", reason, in.ID, wantOffline, "critical")
	case prev == model.StateOffline:
		c.eventAsync("info", name, "Kunde wieder erreichbar", "Zustand: "+stateWords[state]+".", in.ID, wantOffline, "critical")
	case prev == model.StateNew:
		// the first summary is reported by ingest
	default:
		sev := map[string]string{model.StateCrit: "critical", model.StateWarn: "warning"}[state]
		if sev == "" {
			sev = "info"
		}
		c.eventAsync(sev, name, "Zustand: "+stateWords[state], "Vorher: "+stateWords[prev]+".", in.ID, false, sev)
	}
}

// saveLocked persists a status (c.mu held).
func (c *Core) saveLocked(st *model.InstanceStatus) {
	if err := c.St.SaveStatus(*st); err != nil {
		log.Printf("save status %s: %v", st.ID, err)
	}
}

// ---- events and notifications ----

func channelsOn(s notify.Settings) bool { return s.MailEnabled || s.HookEnabled || s.TelegramEnabled }

// Event writes an event (and notifies when notifyIt is set and severity passes the filter).
func (c *Core) Event(severity, source, title, body, instanceID string, notifyIt bool) {
	c.event(severity, source, title, body, instanceID, notifyIt, severity)
}

// eventAsync is event about the state of an instance for callers holding c.mu (the event itself
// does not take it). Only an outage is a message that can be out of date later.
func (c *Core) eventAsync(severity, source, title, body, instanceID string, notifyIt bool, gate string) {
	c.eventAbout(msgRef{Instance: instanceID}, severity != "critical", severity, source, title, body, notifyIt, gate)
}

// event writes an event; the notification is filtered by gate instead of severity (a
// "wieder erreichbar" info goes out when the offline notification itself was wanted).
func (c *Core) event(severity, source, title, body, instanceID string, notifyIt bool, gate string) {
	if gate == "" {
		gate = severity
	}
	ev := store.Event{TS: c.Now().Unix(), Severity: severity, Source: source, Title: title, Body: body, InstanceID: instanceID}
	if _, err := c.St.AddEvent(ev); err != nil {
		log.Printf("event: %v", err)
	}
	log.Printf("[%s] %s: %s %s", severity, source, title, strings.ReplaceAll(body, "\n", " "))
	if notifyIt {
		c.send(c.message(severity, source, title, body), gate, instanceID)
	}
}

func (c *Core) message(severity, source, title, body string) notify.Message {
	host := c.Name()
	if host == "" {
		host = "Zentrale"
	}
	return notify.Message{Severity: severity, Source: source, Title: title, Body: body,
		Host: host, URL: c.PublicURL(), Version: c.Opt.Version, Time: c.Now()}
}

// notifyOrder is how long a message waits for the one before it.
const notifyOrder = 10 * time.Second

// send delivers m in the background when a channel is on and gate passes the filter. The
// first failure becomes a warning event; later ones are only logged until one succeeds.
// Messages of one instance keep their order ("Wieder OK" after "Kritisch"), but none waits
// longer than notifyOrder for the one before.
func (c *Core) send(m notify.Message, gate, instanceID string) {
	ns := c.Settings().Notify
	if !channelsOn(ns) || !ns.Wants(gate) {
		return
	}
	done := make(chan struct{})
	c.sentMu.Lock()
	before := c.sent[instanceID]
	if c.sent == nil {
		c.sent = map[string]chan struct{}{}
	}
	c.sent[instanceID] = done
	c.sentMu.Unlock()
	c.notifyWG.Add(1)
	go func() {
		defer c.notifyWG.Done()
		defer close(done)
		if before != nil {
			t := time.NewTimer(notifyOrder)
			select {
			case <-before:
			case <-t.C:
			}
			t.Stop()
		}
		ctx, cancel := context.WithTimeout(context.Background(), notifyTimeout)
		defer cancel()
		c.deliver(ctx, ns, m)
	}()
}

// WaitNotify waits for running notifications (tests).
func (c *Core) WaitNotify() { c.notifyWG.Wait() }

func fmtAge(s int64) string {
	switch {
	case s < 120:
		return fmt.Sprintf("%d s", s)
	case s < 7200:
		return fmt.Sprintf("%d Min.", s/60)
	case s < 2*86400:
		return fmt.Sprintf("%d Std.", s/3600)
	}
	return fmt.Sprintf("%d Tagen", s/86400)
}

// sortedIDs returns the instance ids by display name (c.mu held).
func (c *Core) sortedIDsLocked() []string {
	ids := make([]string, 0, len(c.inst))
	for id := range c.inst {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(i, j int) bool {
		a, b := strings.ToLower(displayName(c.inst[ids[i]], c.st[ids[i]])), strings.ToLower(displayName(c.inst[ids[j]], c.st[ids[j]]))
		if a != b {
			return a < b
		}
		return ids[i] < ids[j]
	})
	return ids
}
