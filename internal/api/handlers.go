package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"pk95zentrale/internal/core"
	"pk95zentrale/internal/model"
	"pk95zentrale/internal/notify"
	"pk95zentrale/internal/store"
)

// ---- instances ----

// instanceOut is an instance without secrets.
type instanceOut struct {
	model.Instance
	TokenHash   string `json:"token_hash,omitempty"`
	APIToken    string `json:"api_token"`
	HasAPIToken bool   `json:"has_api_token"`
}

func redactInstance(in model.Instance) instanceOut {
	return instanceOut{Instance: in, HasAPIToken: in.APIToken != ""}
}

// baseURL is the address of the Zentrale: the setting/env, else from the request (scheme and
// host; X-Forwarded-* only from a loopback or private peer).
func (s *Server) baseURL(r *http.Request) string {
	if u := s.C.PublicURL(); u != "" {
		return u
	}
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	host := r.Host
	if s.fromProxy(r) {
		if p := firstValue(r.Header.Get("X-Forwarded-Proto")); p == "https" || p == "http" {
			scheme = p
		}
		if h := firstValue(r.Header.Get("X-Forwarded-Host")); h != "" {
			host = h
		}
	}
	return scheme + "://" + host
}

func (s *Server) overview(w http.ResponseWriter, r *http.Request) {
	ov, err := s.C.Overview(r.Context())
	if err != nil {
		internalErr(w, "overview", err)
		return
	}
	writeJSON(w, http.StatusOK, ov)
}

func (s *Server) listInstances(w http.ResponseWriter, r *http.Request) {
	rows := s.C.Rows()
	if r.URL.Query().Get("stats") == "1" {
		if err := s.C.AddStats(r.Context(), rows); err != nil {
			internalErr(w, "instances", err)
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"instances": rows})
}

func (s *Server) getInstance(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	in, err := s.C.Instance(id)
	if err != nil {
		fail(w, err)
		return
	}
	row, _ := s.C.Row(id)
	st, _ := s.C.Status(id)
	now := s.C.Now()
	seg7, err := s.C.Timeline(r.Context(), id, now.Add(-7*24*time.Hour).Unix())
	if err != nil {
		internalErr(w, "timeline", err)
		return
	}
	seg30, err := s.C.Timeline(r.Context(), id, now.Add(-30*24*time.Hour).Unix())
	if err != nil {
		internalErr(w, "timeline", err)
		return
	}
	alerts, err := s.C.St.Alerts(r.Context(), store.AlertQuery{InstanceID: id, Limit: 50})
	if err != nil {
		internalErr(w, "alerts", err)
		return
	}
	events, err := s.C.St.Events(r.Context(), store.EventQuery{InstanceID: id, Limit: 20})
	if err != nil {
		internalErr(w, "events", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"instance": redactInstance(in), "row": row, "status": st, "push_url": s.baseURL(r) + "/api/v1/push",
		"timeline": seg7, "avail_7d": core.Availability(seg7), "avail_30d": core.Availability(seg30),
		"alerts": s.C.AlertRows(alerts, true), "events": events,
	})
}

// instanceIn is the form of an instance.
type instanceIn struct {
	Name        string `json:"name"`
	Alias       string `json:"alias"`
	Group       string `json:"group"`
	Notes       string `json:"notes"`
	Mode        string `json:"mode"`
	Interval    int    `json:"interval"`
	Enabled     *bool  `json:"enabled"`
	NoAlerts    bool   `json:"no_alerts"`
	URL         string `json:"url"`
	APIToken    string `json:"api_token"`
	Fingerprint string `json:"fingerprint"`
	Insecure    bool   `json:"insecure"`
}

func (s *Server) saveInstance(w http.ResponseWriter, r *http.Request) {
	var req instanceIn
	if !decode(w, r, &req) {
		return
	}
	in := model.Instance{ID: r.PathValue("id"), Name: req.Name, Alias: req.Alias, Group: req.Group, Notes: req.Notes, Mode: req.Mode, Interval: req.Interval,
		Enabled: req.Enabled == nil || *req.Enabled, NoAlerts: req.NoAlerts, URL: req.URL, APIToken: req.APIToken,
		Fingerprint: req.Fingerprint, Insecure: req.Insecure}
	if in.ID != "" {
		old, err := s.C.Instance(in.ID)
		if err != nil {
			fail(w, err)
			return
		}
		in.MaintenanceUntil = old.MaintenanceUntil
	}
	saved, plain, errs, err := s.C.SaveInstance(in)
	if fieldErrs(w, errs) {
		return
	}
	if err != nil {
		fail(w, err)
		return
	}
	out := map[string]any{"instance": redactInstance(saved), "push_url": s.baseURL(r) + "/api/v1/push"}
	if plain != "" {
		out["token"] = plain
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) deleteInstance(w http.ResponseWriter, r *http.Request) {
	if err := s.C.DeleteInstance(r.PathValue("id")); err != nil {
		fail(w, err)
		return
	}
	ok(w)
}

func (s *Server) rotateToken(w http.ResponseWriter, r *http.Request) {
	plain, err := s.C.RotateToken(r.PathValue("id"))
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"token": plain, "push_url": s.baseURL(r) + "/api/v1/push"})
}

func (s *Server) pullNow(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 40*time.Second)
	defer cancel()
	if err := s.C.PullNow(ctx, r.PathValue("id")); err != nil {
		fail(w, err)
		return
	}
	row, _ := s.C.Row(r.PathValue("id"))
	writeJSON(w, http.StatusOK, map[string]any{"row": row})
}

func (s *Server) probe(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ID          string `json:"id"`
		URL         string `json:"url"`
		APIToken    string `json:"api_token"`
		Fingerprint string `json:"fingerprint"`
		Insecure    bool   `json:"insecure"`
	}
	if !decode(w, r, &req) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 40*time.Second)
	defer cancel()
	res := s.C.Probe(ctx, model.Instance{ID: req.ID, URL: req.URL, APIToken: strings.TrimSpace(req.APIToken),
		Fingerprint: req.Fingerprint, Insecure: req.Insecure})
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) maintenance(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Until int64 `json:"until"` // 0 = end
	}
	if !decode(w, r, &req) {
		return
	}
	now := s.C.Now().Unix()
	if req.Until != 0 && (req.Until <= now || req.Until > now+90*86400) {
		fieldErrs(w, map[string]string{"until": "Ende in der Zukunft angeben (höchstens 90 Tage)."})
		return
	}
	if err := s.C.SetMaintenance(r.PathValue("id"), req.Until); err != nil {
		fail(w, err)
		return
	}
	ok(w)
}

func (s *Server) timeline(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, err := s.C.Instance(id); err != nil {
		fail(w, err)
		return
	}
	days := intParam(r.URL.Query().Get("days"), 7, 1, 400)
	segs, err := s.C.Timeline(r.Context(), id, s.C.Now().Add(-time.Duration(days)*24*time.Hour).Unix())
	if err != nil {
		internalErr(w, "timeline", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"segments": segs, "availability": core.Availability(segs)})
}

// device answers one device of a customer with its checks and series.
func (s *Server) device(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 40*time.Second)
	defer cancel()
	v, err := s.C.DeviceView(ctx, r.PathValue("id"), r.PathValue("dev"))
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, v)
}

// deviceSeries answers the time series of a device.
func (s *Server) deviceSeries(w http.ResponseWriter, r *http.Request) {
	list, err := s.C.DeviceSeries(r.PathValue("id"), r.PathValue("dev"))
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"series": list})
}

// deviceSparks answers the last hours of all series of a device.
func (s *Server) deviceSparks(w http.ResponseWriter, r *http.Request) {
	list, err := s.C.Sparks(r.PathValue("id"), r.PathValue("dev"))
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"series": list})
}

// deviceAlerts answers the alerts of a device and its attached agents, newest first:
// ?also=<agent>,<agent>&check=<key>&before=<id>.
func (s *Server) deviceAlerts(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	if _, err := s.C.Instance(r.PathValue("id")); err != nil {
		fail(w, err)
		return
	}
	ids := []string{r.PathValue("dev")}
	if q.Get("also") != "" {
		ids = append(ids, strings.Split(q.Get("also"), ",")...)
	}
	if len(ids) > 200 {
		writeErr(w, http.StatusBadRequest, "Zu viele Geräte.")
		return
	}
	before, _ := strconv.ParseInt(q.Get("before"), 10, 64)
	limit := intParam(q.Get("limit"), 100, 1, 500)
	list, err := s.C.St.Alerts(r.Context(), store.AlertQuery{InstanceID: r.PathValue("id"), DeviceIDs: ids, CheckKey: q.Get("check"), Before: before, Limit: limit})
	if err != nil {
		internalErr(w, "alerts", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"alerts": s.C.AlertRows(list, true), "more": len(list) == limit})
}

const (
	maxChartSeries = 16
	minChartSpan   = 60
	maxChartSpan   = 400 * 86400
)

var chartRanges = map[string]int64{"1h": 3600, "6h": 6 * 3600, "24h": 86400, "7d": 7 * 86400, "30d": 30 * 86400, "1y": 365 * 86400}

// chartWindow reads ?range=24h or ?from=<unix>&to=<unix>.
func chartWindow(q url.Values, now int64) (from, to int64, ok bool) {
	if !q.Has("from") && !q.Has("to") {
		span, ok := chartRanges[q.Get("range")]
		return now - span, now, ok
	}
	from, err1 := strconv.ParseInt(q.Get("from"), 10, 64)
	to, err2 := strconv.ParseInt(q.Get("to"), 10, 64)
	to = min(to, now)
	return from, to, err1 == nil && err2 == nil && from > 0 && to-from >= minChartSpan && to-from <= maxChartSpan
}

// deviceValues answers the course of series: ?series=1,2 and a window (chartWindow).
func (s *Server) deviceValues(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	from, to, ok := chartWindow(q, s.C.Now().Unix())
	if !ok {
		writeErr(w, http.StatusBadRequest, "Ungültiger Zeitraum.")
		return
	}
	var ids []int64
	for _, x := range strings.Split(q.Get("series"), ",") {
		id, err := strconv.ParseInt(x, 10, 64)
		if err != nil {
			writeErr(w, http.StatusBadRequest, "Ungültige Auswahl der Messreihen.")
			return
		}
		ids = append(ids, id)
	}
	if len(ids) > maxChartSeries {
		writeErr(w, http.StatusBadRequest, "Höchstens "+strconv.Itoa(maxChartSeries)+" Messreihen auf einmal.")
		return
	}
	list, err := s.C.History(r.PathValue("id"), ids, from, to)
	if err != nil {
		fail(w, err)
		return
	}
	step := int64(0)
	for _, h := range list {
		step = max(step, h.Step)
	}
	writeJSON(w, http.StatusOK, map[string]any{"from": from, "to": to, "step": step, "series": list})
}

func (s *Server) devices(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"devices": s.C.Devices()})
}

func intParam(v string, def, lo, hi int) int {
	n, err := strconv.Atoi(v)
	if err != nil {
		return def
	}
	return min(max(n, lo), hi)
}

func (s *Server) alerts(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	if q.Get("state") != "all" {
		list, err := s.C.ActiveAlerts(r.Context())
		if err != nil {
			internalErr(w, "alerts", err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"alerts": list})
		return
	}
	before, _ := strconv.ParseInt(q.Get("before"), 10, 64)
	limit := intParam(q.Get("limit"), 100, 1, 500)
	list, err := s.C.St.Alerts(r.Context(), store.AlertQuery{InstanceID: q.Get("instance"), Before: before, Limit: limit})
	if err != nil {
		internalErr(w, "alerts", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"alerts": s.C.AlertRows(list, true), "more": len(list) == limit})
}

func (s *Server) events(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	before, _ := strconv.ParseInt(q.Get("before"), 10, 64)
	list, err := s.C.St.Events(r.Context(), store.EventQuery{MinSeverity: q.Get("severity"), InstanceID: q.Get("instance"), Before: before, Limit: 50})
	if err != nil {
		internalErr(w, "events", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"events": list, "more": len(list) == 50})
}

// ---- settings ----

type notifyOut struct {
	notify.Settings
	SMTPPass         string `json:"smtp_password"`
	HookToken        string `json:"hook_token"`
	TelegramToken    string `json:"telegram_token"`
	HasSMTPPassword  bool   `json:"has_smtp_password"`
	HasHookToken     bool   `json:"has_hook_token"`
	HasTelegramToken bool   `json:"has_telegram_token"`
}

type heartbeatOut struct {
	core.HeartbeatSettings
	core.HeartbeatStatus
}

type settingsOut struct {
	General core.GeneralSettings `json:"general"`
	Notify  notifyOut            `json:"notify"`
	Alerts  core.AlertSettings   `json:"alerts"`
	// Thresholds for all customers.
	Thresholds []model.Threshold `json:"thresholds"`
	// Env lists the settings fixed by the environment (PK95ZEN_NAME, PK95ZEN_PUBLIC_URL).
	Env      map[string]string    `json:"env"`
	Sessions core.SessionSettings `json:"sessions"`
	// Heartbeat with the result of the last call.
	Heartbeat heartbeatOut `json:"heartbeat"`
}

func (s *Server) redactSettings(st core.Settings) settingsOut {
	n := st.Notify
	out := notifyOut{Settings: n, HasSMTPPassword: n.SMTPPass != "", HasHookToken: n.HookToken != "", HasTelegramToken: n.TelegramToken != ""}
	out.Settings.SMTPPass, out.Settings.HookToken, out.Settings.TelegramToken = "", "", ""
	env := map[string]string{}
	if s.C.Opt.Name != "" {
		env["name"] = s.C.Opt.Name
	}
	if s.C.Opt.PublicURL != "" {
		env["public_url"] = s.C.Opt.PublicURL
	}
	return settingsOut{General: st.General, Notify: out, Alerts: st.Alerts, Thresholds: st.Thresholds, Env: env, Sessions: st.Sessions,
		Heartbeat: heartbeatOut{st.Heartbeat, s.C.Heartbeat()}}
}

func (s *Server) getSettings(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.redactSettings(s.C.Settings()))
}

// putSettings saves the sections present in the body (the UI sends one per form); keys
// missing inside a section keep their value.
func (s *Server) putSettings(w http.ResponseWriter, r *http.Request) {
	var in map[string]json.RawMessage
	if !decode(w, r, &in) {
		return
	}
	cur := s.C.Settings()
	present := func(k string) (json.RawMessage, bool) {
		raw, ok := in[k]
		return raw, ok && !bytes.Equal(bytes.TrimSpace(raw), []byte("null"))
	}
	if _, ok := present("thresholds"); ok {
		cur.Thresholds = nil // decoded anew, not into the list in use
	}
	for key, dst := range map[string]any{"general": &cur.General, "notify": &cur.Notify, "alerts": &cur.Alerts, "thresholds": &cur.Thresholds,
		"sessions": &cur.Sessions, "heartbeat": &cur.Heartbeat} {
		if raw, ok := present(key); ok {
			if err := json.Unmarshal(raw, dst); err != nil {
				writeErr(w, http.StatusBadRequest, badJSON(err))
				return
			}
		}
	}
	errs, err := s.C.SaveSettings(cur)
	if fieldErrs(w, errs) {
		return
	}
	if err != nil {
		internalErr(w, "settings", err)
		return
	}
	writeJSON(w, http.StatusOK, s.redactSettings(s.C.Settings()))
}

func (s *Server) testNotify(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Notify json.RawMessage `json:"notify"`
	}
	if !decode(w, r, &req) {
		return
	}
	n := s.C.Settings().Notify
	if len(req.Notify) > 0 {
		if err := json.Unmarshal(req.Notify, &n); err != nil {
			writeErr(w, http.StatusBadRequest, badJSON(err))
			return
		}
	}
	ctx, cancel := context.WithTimeout(r.Context(), 40*time.Second)
	defer cancel()
	if err := s.C.TestNotify(ctx, n); err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	ok(w)
}

func (s *Server) telegramChats(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token string `json:"token"`
	}
	if !decode(w, r, &req) {
		return
	}
	token := strings.TrimSpace(req.Token)
	if token == "" {
		token = s.C.Settings().Notify.TelegramToken
	}
	if !notify.ValidTelegramToken(token) {
		fieldErrs(w, map[string]string{"telegram_token": "Zuerst den Bot-Token von @BotFather eintragen."})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	chats, err := notify.TelegramChats(ctx, token)
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	if chats == nil {
		chats = []notify.TelegramChat{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"chats": chats})
}

func (s *Server) system(w http.ResponseWriter, r *http.Request) {
	rows := s.C.Rows()
	devs := 0
	for _, x := range rows {
		devs += x.Devices
	}
	dataDir := s.C.Opt.DataDir
	if s.C.Opt.PublicDemo {
		dataDir = "" // a temporary directory, of no interest to visitors
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"version": s.C.Opt.Version, "name": s.C.Name(), "started": s.C.Started, "db_size": s.C.St.DBSize(),
		"instances": len(rows), "devices": devs, "data_dir": dataDir, "demo": s.C.Opt.Demo,
		"push_url": s.baseURL(r) + "/api/v1/push", "fingerprint": s.Opt.Fingerprint, "trusted": s.Opt.Trusted,
		"user": currentUser(r).Username, "time": s.C.Now().Unix(),
	})
}
