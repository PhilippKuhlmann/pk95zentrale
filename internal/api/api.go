// Package api serves the JSON API of the web UI, the push endpoint for the PK95 Monitoring
// containers and the embedded web UI.
package api

import (
	"compress/gzip"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"pk95zentrale/internal/core"
	"pk95zentrale/internal/model"
	"pk95zentrale/internal/store"
)

const (
	cookieName = "pk95zen_session"
	// sessionTTL is only the outer limit; the settings end sessions much earlier (core.Sessions)
	sessionTTL = 400 * 24 * time.Hour
	csp        = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"
)

// Options describe how the server is reached.
type Options struct {
	Secure      bool   // served over HTTPS (session cookie with Secure)
	Fingerprint string // SHA-256 of the server certificate (AA:BB:…), "" without TLS
	PubKeyPin   string // base64 SHA-256 of its public key
	Trusted     bool   // the certificate is trusted by the system CAs
	// TrustedProxies (PK95_TRUSTED_PROXIES): only their X-Forwarded-* headers count. Empty =
	// those of every loopback or private peer.
	TrustedProxies []netip.Prefix
	// DemoMonitoringURL is where links into a customer's monitoring lead in the public demo.
	DemoMonitoringURL string
	Restart           func() // start anew with a restored backup
}

// Server is the HTTP handler.
type Server struct {
	C   *core.Core
	Web fs.FS
	Opt Options

	mux *http.ServeMux

	pushing turns // pushes per customer

	limMu sync.Mutex
	hits  map[string]*window     // requests of screens per IP
	fails map[string][]time.Time // failed logins, setup codes and push tokens per IP
	swept time.Time              // last sweep of fails (limMu)

	ceremonies ceremonies // open passkey registrations and sign-ins
	totp       totpWaits  // password sign-ins waiting for their code, open TOTP set-ups

	demoLogins quota         // sign-ins of the public demo (login)
	failEvents quota         // events about failed sign-ins (loginFailed)
	codeEvents quota         // the same for a right password with a wrong code
	slowDown   time.Duration // of sign-ins to an account under attack

	setupMu sync.Mutex

	// routeList records every route with its access class; the tests check that nothing is
	// reachable without authentication by accident.
	routeList []route
}

type route struct {
	pattern string
	access  string // "public", "session", "push", "screen"
}

// New builds the handler.
func New(c *core.Core, web fs.FS, opt Options) *Server {
	s := &Server{C: c, Web: web, Opt: opt, mux: http.NewServeMux(), fails: map[string][]time.Time{}, hits: map[string]*window{}, slowDown: 2 * time.Second,
		demoLogins: quota{window: 15 * time.Minute, total: 2000}, failEvents: quota{window: time.Hour, total: 20}, codeEvents: quota{window: time.Hour, total: 20}}
	s.routes()
	return s
}

// ServeHTTP implements http.Handler.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("X-Frame-Options", "DENY")
	h.Set("Referrer-Policy", "same-origin")
	if !strings.HasPrefix(r.URL.Path, "/api/") {
		h.Set("Content-Security-Policy", csp)
	}
	if s.C.Opt.PublicDemo && !demoAllows(r) {
		writeErr(w, http.StatusForbidden, demoLocked)
		return
	}
	s.mux.ServeHTTP(w, r)
}

func (s *Server) routes() {
	m := s.mux
	pub := func(pattern string, h http.HandlerFunc) {
		s.routeList = append(s.routeList, route{pattern, "public"})
		m.HandleFunc(pattern, h)
	}
	pub("GET /api/session", s.getSession)
	// Sign-in, sign-out and setup need the CSRF header too: another site must not sign a
	// browser in to an account of its choice (login CSRF) or out of the Zentrale.
	pub("POST /api/login", csrf(s.login))
	pub("POST /api/login/passkey/begin", s.loginPasskeyBegin)
	pub("POST /api/login/passkey", s.loginPasskey)
	pub("POST /api/login/totp", csrf(s.loginTOTP))
	pub("POST /api/logout", csrf(s.logout))
	pub("POST /api/setup", csrf(s.setup))
	pub("POST /api/setup/restore", csrf(s.setupRestore))

	// push from the containers (bearer push token of the instance)
	s.routeList = append(s.routeList, route{"POST /api/v1/push", "push"})
	m.HandleFunc("POST /api/v1/push", s.push)

	// dashboards on a TV (secret of the screen's link)
	tv := func(pattern string, h func(http.ResponseWriter, *http.Request, store.Screen)) {
		s.routeList = append(s.routeList, route{pattern, "screen"})
		m.HandleFunc(pattern, s.screen(h))
	}
	tv("GET /api/screen", s.screenConfig)
	tv("GET /api/screen/boards/{id}", s.screenData)

	a := func(pattern string, h http.HandlerFunc) {
		s.routeList = append(s.routeList, route{pattern, "session"})
		m.Handle(pattern, s.auth(pattern, h))
	}
	a("GET /api/overview", s.overview)
	a("GET /api/instances", s.listInstances)
	a("POST /api/instances", s.saveInstance)
	a("POST /api/instances/probe", s.probe)
	a("GET /api/instances/{id}", s.getInstance)
	a("PUT /api/instances/{id}", s.saveInstance)
	a("DELETE /api/instances/{id}", s.deleteInstance)
	a("POST /api/instances/{id}/token", s.rotateToken)
	a("POST /api/instances/{id}/pull", s.pullNow)
	a("POST /api/instances/{id}/maintenance", s.maintenance)
	a("GET /api/instances/{id}/timeline", s.timeline)
	a("GET /api/instances/{id}/devices/{dev}", s.device)
	a("GET /api/instances/{id}/devices/{dev}/series", s.deviceSeries)
	a("GET /api/instances/{id}/devices/{dev}/sparks", s.deviceSparks)
	a("GET /api/instances/{id}/devices/{dev}/metrics", s.deviceValues)
	a("GET /api/instances/{id}/devices/{dev}/alerts", s.deviceAlerts)
	a("PUT /api/instances/{id}/thresholds", s.saveInstanceThresholds)
	a("GET /api/thresholds", s.getThresholds)
	a("GET /api/dashboards", s.listBoards)
	a("POST /api/dashboards", s.saveBoard)
	a("PUT /api/dashboards/{id}", s.saveBoard)
	a("DELETE /api/dashboards/{id}", s.deleteBoard)
	a("GET /api/dashboards/{id}/data", s.boardData)
	a("GET /api/dashboards/{id}/preview", s.previewTile)
	a("GET /api/dashboards/{id}/screen", s.boardScreen)
	a("GET /api/screens", s.listScreens)
	a("POST /api/screens", s.saveScreen)
	a("PUT /api/screens/{id}", s.saveScreen)
	a("DELETE /api/screens/{id}", s.deleteScreen)
	a("POST /api/screens/{id}/link", s.rotateScreen)
	a("GET /api/devices", s.devices)
	a("GET /api/alerts", s.alerts)
	a("GET /api/events", s.events)
	a("GET /api/settings", s.getSettings)
	a("PUT /api/settings", s.putSettings)
	a("POST /api/settings/test", s.testNotify)
	a("POST /api/settings/telegram/chats", s.telegramChats)
	a("POST /api/account/password", s.changePassword)
	a("GET /api/passkeys", s.listPasskeys)
	a("POST /api/passkeys/begin", s.addPasskeyBegin)
	a("POST /api/passkeys", s.addPasskey)
	a("DELETE /api/passkeys/{id}", s.deletePasskey)
	a("GET /api/account/totp", s.getTOTP)
	a("POST /api/account/totp/begin", s.beginTOTP)
	a("POST /api/account/totp", s.enableTOTP)
	a("POST /api/account/totp/disable", s.disableTOTP)
	a("POST /api/account/totp/recovery", s.newRecovery)
	a("GET /api/users", s.listUsers)
	a("POST /api/users", s.createUser)
	a("PUT /api/users/{id}", s.setUserRole)
	a("DELETE /api/users/{id}", s.deleteUser)
	a("POST /api/users/{id}/password", s.resetUserPassword)
	a("DELETE /api/users/{id}/passkeys", s.deleteUserPasskeys)
	a("DELETE /api/users/{id}/totp", s.resetUserTOTP)
	a("GET /api/serverbackup", s.getServerBackup)
	a("PUT /api/serverbackup", s.putServerBackup)
	a("POST /api/serverbackup/run", s.runServerBackup)
	a("POST /api/serverbackup/restore", s.restoreUpload)
	a("POST /api/serverbackup/files/{name}/download", s.downloadBackup)
	a("POST /api/serverbackup/files/{name}/restore", s.restoreFile)
	a("DELETE /api/serverbackup/files/{name}", s.deleteBackup)
	a("GET /api/system", s.system)

	m.Handle("/", s.static())
}

// ---- helpers ----

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// unavailable answers when the database could not be asked. Not 401: the page would sign the user
// out, and a program would take its token for invalid.
func unavailable(w http.ResponseWriter, what string, err error) {
	log.Printf("%s: %v", what, err)
	w.Header().Set("Retry-After", "10")
	writeErr(w, http.StatusServiceUnavailable, "Die Datenbank ist gerade nicht erreichbar. Details stehen im Protokoll des Servers.")
}

func writeErr(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]any{"error": msg})
}

// fieldErrs answers 422 with the field errors; it returns false when there are none.
func fieldErrs(w http.ResponseWriter, errs map[string]string) bool {
	if len(errs) == 0 {
		return false
	}
	writeJSON(w, http.StatusUnprocessableEntity, map[string]any{"error": "Bitte die markierten Felder prüfen.", "fields": errs})
	return true
}

func fail(w http.ResponseWriter, err error) {
	if errors.Is(err, store.ErrNotFound) {
		writeErr(w, http.StatusNotFound, "Nicht gefunden.")
		return
	}
	writeErr(w, http.StatusBadGateway, err.Error())
}

// internalErr logs an unexpected error and answers 500 without its details.
func internalErr(w http.ResponseWriter, what string, err error) {
	log.Printf("%s: %v", what, err)
	writeErr(w, http.StatusInternalServerError, "Interner Fehler. Details stehen im Protokoll des Servers.")
}

const maxBody = 1 << 20

func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	return decodeLimit(w, r, v, maxBody)
}

// unzip replaces a compressed body by its content; the limit of decodeLimit then counts for that.
func unzip(w http.ResponseWriter, r *http.Request) bool {
	switch r.Header.Get("Content-Encoding") {
	case "", "identity":
		return true
	case "gzip":
	default:
		writeErr(w, http.StatusUnsupportedMediaType, "Diese Komprimierung wird nicht unterstützt.")
		return false
	}
	zr, err := gzip.NewReader(http.MaxBytesReader(w, r.Body, core.MaxSummary))
	if err != nil {
		writeErr(w, http.StatusBadRequest, "Ungültige Anfrage: beschädigte Komprimierung.")
		return false
	}
	r.Body = zr
	return true
}

func decodeLimit(w http.ResponseWriter, r *http.Request, v any, limit int64) bool {
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	if err := json.NewDecoder(r.Body).Decode(v); err != nil {
		var mbe *http.MaxBytesError
		if errors.As(err, &mbe) {
			writeErr(w, http.StatusRequestEntityTooLarge, "Anfrage zu groß.")
			return false
		}
		writeErr(w, http.StatusBadRequest, badJSON(err))
		return false
	}
	return true
}

func decodeSummary(w http.ResponseWriter, r *http.Request, sum *model.Summary) bool {
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, core.MaxSummary))
	if err == nil {
		err = core.DecodeSummary(b, sum)
	}
	var mbe *http.MaxBytesError
	switch {
	case err == nil:
		return true
	case errors.As(err, &mbe):
		writeErr(w, http.StatusRequestEntityTooLarge, "Anfrage zu groß.")
	case errors.Is(err, core.ErrTooLarge): // a container sends it again without the details
		writeErr(w, http.StatusRequestEntityTooLarge, err.Error())
	default:
		writeErr(w, http.StatusBadRequest, badJSON(err))
	}
	return false
}

const (
	pushWait = 5 * time.Second
	pushRead = 45 * time.Second
)

// turns lets one at a time in per key.
type turns struct {
	mu sync.Mutex
	m  map[string]chan struct{}
}

// enter waits up to wait for its turn; done ends it.
func (t *turns) enter(ctx context.Context, key string, wait time.Duration) (done func(), ok bool) {
	t.mu.Lock()
	ch := t.m[key]
	if ch == nil {
		if t.m == nil {
			t.m = map[string]chan struct{}{}
		}
		ch = make(chan struct{}, 1)
		t.m[key] = ch
	}
	t.mu.Unlock()
	done = func() { <-ch }
	select {
	case ch <- struct{}{}:
		return done, true
	default:
	}
	timer := time.NewTimer(wait)
	defer timer.Stop()
	select {
	case ch <- struct{}{}:
		return done, true
	case <-timer.C:
	case <-ctx.Done():
	}
	return nil, false
}

// badJSON describes a JSON decoding error without Go type names.
func badJSON(err error) string {
	var se *json.SyntaxError
	var te *json.UnmarshalTypeError
	switch {
	case errors.As(err, &te) && te.Field != "":
		return "Ungültige Anfrage: Feld „" + te.Field + "“ hat den falschen Typ."
	case errors.As(err, &se):
		return "Ungültige Anfrage: kein gültiges JSON."
	}
	return "Ungültige Anfrage."
}

func ok(w http.ResponseWriter) { writeJSON(w, http.StatusOK, map[string]any{"ok": true}) }

func randomToken(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func remoteIP(r *http.Request) string {
	h, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return h
}

// clientIP is the address of the caller. With trusted proxies configured see forwardedFor;
// otherwise, without TLS the server runs behind a reverse proxy: from a loopback or private
// peer the last X-Forwarded-For address is the client.
func (s *Server) clientIP(r *http.Request) string {
	if len(s.Opt.TrustedProxies) > 0 {
		return s.forwardedFor(r)
	}
	ip := remoteIP(r)
	xff := r.Header.Get("X-Forwarded-For")
	if s.Opt.Secure || xff == "" || !s.fromProxy(r) {
		return ip
	}
	parts := strings.Split(xff, ",")
	if last := strings.TrimSpace(parts[len(parts)-1]); net.ParseIP(last) != nil {
		return last
	}
	return ip
}

func firstValue(s string) string {
	if i := strings.IndexByte(s, ','); i >= 0 {
		s = s[:i]
	}
	return strings.TrimSpace(s)
}

func bearer(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if len(h) > 7 && strings.EqualFold(h[:7], "bearer ") {
		return strings.TrimSpace(h[7:])
	}
	return ""
}

// ---- rate limit of failures ----

// maxFails failures within 15 minutes block an address or account.
const maxFails = 10

// maxFailIPs bounds the failure map: beyond it, addresses without a recent failure are dropped
// (otherwise every address that ever failed once would stay in memory).
const maxFailIPs = 10000

const (
	tooMany       = "Zu viele Fehlversuche. Bitte 15 Minuten warten."
	tooManyLogins = "Zu viele Anmeldungen von dieser Adresse. Bitte 15 Minuten warten."
	// demoLoginMax: sign-ins to the public demo per address and 15 minutes (each stores a session)
	demoLoginMax = 30
)

// limitKey is the rate limit key of the caller: its address, for IPv6 the /64 network (one
// connection usually gets a whole /64, so per-address limits would not limit anything).
func (s *Server) limitKey(r *http.Request) string {
	return ipKey(s.clientIP(r))
}

func ipKey(ip string) string {
	a, err := netip.ParseAddr(ip)
	if err != nil || a.Unmap().Is4() {
		return ip
	}
	p, err := a.Prefix(64)
	if err != nil {
		return ip
	}
	return p.String()
}

// limited reports whether ip (or an account, acctKey) had maxFails failures in the last 15 minutes.
func (s *Server) limited(ip string) bool {
	s.limMu.Lock()
	defer s.limMu.Unlock()
	var keep []time.Time
	for _, t := range s.fails[ip] {
		if time.Since(t) < 15*time.Minute {
			keep = append(keep, t)
		}
	}
	if len(keep) == 0 {
		delete(s.fails, ip)
	} else {
		s.fails[ip] = keep
	}
	return len(keep) >= maxFails
}

func (s *Server) failed(ip string) {
	s.limMu.Lock()
	defer s.limMu.Unlock()
	s.addFail(ip, time.Now())
}

// addFail records a failure (limMu held).
func (s *Server) addFail(ip string, now time.Time) {
	// The sweep is O(n): at most once every few seconds, not with every failure once the
	// map is full of recent entries.
	if len(s.fails) >= maxFailIPs && now.Sub(s.swept) >= 5*time.Second {
		s.swept = now
		for k, list := range s.fails {
			if len(list) == 0 || now.Sub(list[len(list)-1]) >= 15*time.Minute {
				delete(s.fails, k)
			}
		}
	}
	list := append(s.fails[ip], now)
	if len(list) > 20 { // the limit only looks at the last 10
		list = list[len(list)-20:]
	}
	s.fails[ip] = list
}

// attempt counts a try for every key before the password is checked, so that parallel requests
// cannot get past the limit. It returns nil when a key is at its limit; otherwise the caller
// calls the result with true when the try was no failure.
func (s *Server) attempt(keys ...string) func(ok bool) {
	for _, k := range keys {
		if s.limited(k) {
			return nil
		}
	}
	s.limMu.Lock()
	defer s.limMu.Unlock()
	for _, k := range keys {
		if len(s.fails[k]) >= maxFails {
			return nil
		}
	}
	now := time.Now()
	for _, k := range keys {
		s.addFail(k, now)
	}
	return func(ok bool) {
		if !ok {
			return
		}
		s.limMu.Lock()
		defer s.limMu.Unlock()
		for _, k := range keys {
			if i := slices.Index(s.fails[k], now); i >= 0 {
				s.fails[k] = slices.Delete(s.fails[k], i, i+1)
			}
			if len(s.fails[k]) == 0 {
				delete(s.fails, k)
			}
		}
	}
}

// acctKey is the limiter key of an account (names have at most 64 characters).
func acctKey(name string) string {
	name = strings.ToLower(strings.TrimSpace(name))
	if len(name) > 64 {
		name = name[:64]
	}
	return "user:" + name
}

// softKey counts the failed logins of an account from every address; it slows logins down
// but never refuses them.
func softKey(acct string) string { return "soft:" + acct }

// ownKey is the limiter key for passwords asked of somebody already signed in. It counts per
// session: failed sign-ins of strangers must not keep the owner from changing the password, nor
// one stolen session from another.
func ownKey(r *http.Request) string {
	c, err := r.Cookie(cookieName)
	if err != nil {
		return "session:"
	}
	h := sha256.Sum256([]byte(c.Value))
	return "session:" + hex.EncodeToString(h[:])
}

// loginFailed notes a failed sign-in in the log (every one, e.g. for fail2ban) and in the events (one
// per address and hour in each of the two quotas: the log of events is for people; a known password
// must not go unnoticed because of the failures before it). Never pass what was typed as the name of an
// unknown account: sometimes it is the password.
func (s *Server) loginFailed(r *http.Request, events *quota, reason, who string) {
	ip := s.clientIP(r)
	log.Printf("login failed from %s: %s", ip, reason)
	if s.C.Opt.PublicDemo { // visitors would see each other's addresses
		return
	}
	if _, ok := events.take(time.Now(), quotaKey{s.limitKey(r), 1}); ok {
		s.C.Event("info", "System", "Anmeldung fehlgeschlagen", "Von "+ip+", "+who+". Weitere Fehlversuche dieser Adresse stehen eine Stunde lang nur im Protokoll des Servers.", "", false)
	}
}

// ---- auth ----

type ctxKey struct{}

// auth requires a session with the role the route needs (see routeRole); mutating requests also need the header X-PK95: 1 (a custom header
// forces a CORS preflight, so other sites cannot send them).
func (s *Server) auth(pattern string, next http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(cookieName)
		if err != nil {
			writeErr(w, http.StatusUnauthorized, "Bitte anmelden.")
			return
		}
		lim := s.C.SessionLimits()
		ss, err := s.C.St.Session(c.Value, lim)
		if errors.Is(err, store.ErrNotFound) {
			writeErr(w, http.StatusUnauthorized, "Sitzung abgelaufen, bitte neu anmelden.")
			return
		}
		if err != nil {
			unavailable(w, "session", err)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Header.Get("X-PK95") != "1" {
			writeErr(w, http.StatusForbidden, "Anfrage abgelehnt.")
			return
		}
		if userActive(r) {
			_ = s.C.St.TouchSession(c.Value, lim)
		}
		if !allowed(ss.User, pattern) {
			writeErr(w, http.StatusForbidden, "Dafür fehlen die Rechte: Nötig ist die Rolle „"+roleNames[requiredRole(pattern)]+"“.")
			return
		}
		next(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, ss.User)))
	})
}

// csrf rejects a request without the header X-PK95: 1 (see auth).
func csrf(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-PK95") != "1" {
			writeErr(w, http.StatusForbidden, "Anfrage abgelehnt.")
			return
		}
		next(w, r)
	}
}

func currentUser(r *http.Request) store.User {
	u, _ := r.Context().Value(ctxKey{}).(store.User)
	return u
}

// SetupCodePath is the file holding the one-time setup code.
func SetupCodePath(dataDir string) string { return filepath.Join(dataDir, "setup-code") }

func (s *Server) setupCode() string {
	b, err := os.ReadFile(SetupCodePath(s.C.Opt.DataDir))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}

func (s *Server) getSession(w http.ResponseWriter, r *http.Request) {
	n, err := s.C.St.UserCount()
	if err != nil {
		unavailable(w, "session", err) // no account would offer the setup
		return
	}
	passkeys, _ := s.C.St.HasPasskeys("") // the login page offers them only when there are any
	resp := map[string]any{"setup": n == 0, "version": s.C.Opt.Version, "name": s.C.Name(), "demo": s.C.Opt.Demo, "passkeys": passkeys}
	if s.C.Opt.PublicDemo {
		resp["public_demo"] = s.demoInfo()
	}
	if c, err := r.Cookie(cookieName); err == nil {
		lim := s.C.SessionLimits()
		if userActive(r) {
			_ = s.C.St.TouchSession(c.Value, lim) // leaves a session alone that has ended
		}
		ss, err := s.C.St.Session(c.Value, lim)
		if err != nil && !errors.Is(err, store.ErrNotFound) {
			unavailable(w, "session", err) // "no user" would end the session in the page
			return
		}
		if err == nil {
			resp["user"], resp["role"] = ss.User.Username, ss.User.Role
			resp["session"] = map[string]any{"left": ss.Left, "max": ss.Max, "idle_minutes": s.C.Sessions().IdleMinutes}
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

// userActive reports a request the person caused (a change, or a read while they were using
// the page), as opposed to the page refreshing itself. Only these keep a session from ending
// for inactivity.
func userActive(r *http.Request) bool {
	return (r.Method != http.MethodGet && r.Method != http.MethodHead) || r.Header.Get("X-PK95-Active") == "1"
}

// secureCookie: HTTPS directly, or plain HTTP from a reverse proxy that terminated HTTPS
// (X-Forwarded-Proto: https, only trusted from a loopback or private address).
func (s *Server) secureCookie(r *http.Request) bool {
	return s.Opt.Secure || (s.fromProxy(r) && strings.EqualFold(firstValue(r.Header.Get("X-Forwarded-Proto")), "https"))
}

// startSession signs the user in; passkeyID is the passkey used, 0 for a password. ErrNotFound: the
// password is no longer the one u was checked with.
func (s *Server) startSession(w http.ResponseWriter, r *http.Request, u store.User, passkeyID int64) error {
	tok := randomToken(32)
	var err error
	if passkeyID == 0 {
		err = s.C.St.CreatePasswordSession(tok, u, sessionTTL)
	} else {
		err = s.C.St.CreateSession(tok, u.ID, passkeyID, sessionTTL)
	}
	if err != nil {
		return err
	}
	if err := s.C.St.NoteLogin(u.ID); err != nil {
		log.Printf("note login: %v", err)
	}
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: tok, Path: "/", HttpOnly: true, Secure: s.secureCookie(r),
		SameSite: http.SameSiteStrictMode, MaxAge: int(sessionTTL.Seconds())})
	return nil
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	var req struct{ Username, Password string }
	if !decode(w, r, &req) {
		return
	}
	// The hard limit counts per address and per account and address: somebody else cannot
	// lock the owner out of the account. Failures of an account from all addresses together
	// (many or spoofed addresses) only slow further tries down.
	ip, acct, peer := s.limitKey(r), acctKey(req.Username), "peer:"+ipKey(remoteIP(r))
	if s.C.Opt.PublicDemo {
		if _, ok := s.demoLogins.take(time.Now(), quotaKey{ip, demoLoginMax}); !ok {
			writeErr(w, http.StatusTooManyRequests, tooManyLogins)
			return
		}
	}
	done := s.attempt(ip, acct+"@"+ip)
	if done == nil {
		writeErr(w, http.StatusTooManyRequests, tooMany)
		return
	}
	// Without PK95_TRUSTED_PROXIES anybody in the network can name another address with every
	// try: the connection itself counts, too. Only slower as well, it may be a proxy everybody uses.
	if !s.C.Opt.PublicDemo && (s.limited(softKey(acct)) || s.limited(softKey(peer))) { // the demo's visitors share one account
		time.Sleep(s.slowDown)
	}
	u, err := s.C.St.UserByName(strings.TrimSpace(req.Username))
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		done(true)
		unavailable(w, "login", err)
		return
	}
	hash := u.Hash
	if err != nil {
		hash = dummyHash()
	}
	valid := checkPassword(hash, req.Password) && err == nil
	if valid && u.TOTP != "" { // the session starts with the code from the app (loginTOTP)
		done(true)
		writeJSON(w, http.StatusOK, map[string]any{"totp": true, "ticket": s.totp.add(totpWait{userID: u.ID, hash: u.Hash})})
		return
	}
	if valid {
		err = s.startSession(w, r, u, 0)
		if err != nil && !errors.Is(err, store.ErrNotFound) {
			done(true)
			internalErr(w, "login", err)
			return
		}
		valid = err == nil // not found: the password was changed while it was checked
	}
	if !valid {
		reason, who := "unknown user name", "unbekannter Benutzername"
		if u.ID != 0 {
			reason, who = "wrong password for "+strconv.Quote(u.Username), "Konto „"+u.Username+"“"
		}
		s.loginFailed(r, &s.failEvents, reason, who)
		s.failed(softKey(acct))
		s.failed(softKey(peer))
		time.Sleep(400 * time.Millisecond)
		writeErr(w, http.StatusUnauthorized, "Benutzername oder Passwort falsch.")
		return
	}
	done(true)
	writeJSON(w, http.StatusOK, sessionUser(u))
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(cookieName); err == nil {
		_ = s.C.St.DeleteSession(c.Value)
	}
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: "", Path: "/", MaxAge: -1, HttpOnly: true,
		Secure: s.secureCookie(r), SameSite: http.SameSiteStrictMode})
	ok(w)
}

func validPassword(pw string) string {
	if len([]rune(pw)) < 10 {
		return "Mindestens 10 Zeichen."
	}
	if len(pw) > 256 {
		return "Höchstens 256 Zeichen."
	}
	return ""
}

func (s *Server) setup(w http.ResponseWriter, r *http.Request) {
	var req struct{ Code, Username, Password string }
	if !decode(w, r, &req) {
		return
	}
	// One setup at a time: the user count check and CreateUser must not interleave.
	s.setupMu.Lock()
	defer s.setupMu.Unlock()
	if !s.checkSetupCode(w, r, req.Code) {
		return
	}
	errs := map[string]string{}
	req.Username = strings.TrimSpace(req.Username)
	if len(req.Username) < 3 || len(req.Username) > 64 || strings.ContainsAny(req.Username, " \t") {
		errs["username"] = "3 bis 64 Zeichen, ohne Leerzeichen."
	}
	if m := validPassword(req.Password); m != "" {
		errs["password"] = m
	}
	if fieldErrs(w, errs) {
		return
	}
	hash, err := hashPassword(req.Password)
	if err != nil {
		fail(w, err)
		return
	}
	id, err := s.C.St.CreateUser(req.Username, hash)
	if err != nil {
		fail(w, err)
		return
	}
	_ = os.Remove(SetupCodePath(s.C.Opt.DataDir))
	_ = s.startSession(w, r, store.User{ID: id, Hash: hash}, 0)
	s.C.Event("info", "System", "Einrichtung abgeschlossen", "Konto „"+req.Username+"“ angelegt.", "", false)
	writeJSON(w, http.StatusOK, sessionUser(store.User{Username: req.Username, Role: store.RoleAdmin}))
}

func (s *Server) changePassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Old string `json:"old"`
		New string `json:"new"`
	}
	if !decode(w, r, &req) {
		return
	}
	u := currentUser(r)
	done := s.attempt(ownKey(r))
	if done == nil {
		writeErr(w, http.StatusTooManyRequests, tooMany)
		return
	}
	if !checkPassword(u.Hash, req.Old) {
		fieldErrs(w, map[string]string{"old": "Aktuelles Passwort stimmt nicht."})
		return
	}
	done(true)
	if m := validPassword(req.New); m != "" {
		fieldErrs(w, map[string]string{"new": m})
		return
	}
	hash, err := hashPassword(req.New)
	if err != nil {
		fail(w, err)
		return
	}
	c, _ := r.Cookie(cookieName)
	err = s.C.St.SetPassword(u.ID, u.Hash, hash, c.Value)
	if errors.Is(err, store.ErrNotFound) {
		fieldErrs(w, map[string]string{"old": "Das Passwort wurde gerade an anderer Stelle geändert."})
		return
	}
	if err != nil {
		internalErr(w, "password", err)
		return
	}
	body := "Von " + s.clientIP(r) + ". Alle anderen Anmeldungen des Kontos wurden beendet."
	if list, err := s.C.St.Passkeys(u.ID); err == nil && len(list) > 0 {
		body += " Eingerichtete Passkeys bleiben gültig – unbekannte bitte entfernen."
	}
	s.C.Event("info", "System", "Benutzer „"+u.Username+"“ hat das Passwort geändert", body, "", false)
	ok(w)
}

// ---- push from the containers ----

// push takes the summary a container posts every N minutes (Einstellungen → Schnittstellen →
// Zentrale in PK95 Monitoring) with Authorization: Bearer <push token of the instance>.
func (s *Server) push(w http.ResponseWriter, r *http.Request) {
	ip := s.clientIP(r)
	if s.limited(ip) {
		w.Header().Set("Retry-After", "900")
		writeErr(w, http.StatusTooManyRequests, tooMany)
		return
	}
	tok := bearer(r)
	if tok == "" {
		w.Header().Set("WWW-Authenticate", `Bearer realm="pk95zentrale"`)
		writeErr(w, http.StatusUnauthorized, "Token fehlt (Authorization: Bearer …).")
		return
	}
	in, err := s.C.PushInstance(tok)
	if err != nil {
		s.failed(ip)
		w.Header().Set("WWW-Authenticate", `Bearer realm="pk95zentrale", error="invalid_token"`)
		writeErr(w, http.StatusUnauthorized, "Token unbekannt. Push-Token des Kunden in der Zentrale nachsehen oder neu erzeugen.")
		return
	}
	if !in.Enabled {
		writeErr(w, http.StatusForbidden, "Der Kunde ist in der Zentrale deaktiviert.")
		return
	}
	// One at a time per customer: a container sends the next one only after the answer. The wait
	// covers one that gave up on its last push while that is still being stored.
	done, free := s.pushing.enter(r.Context(), in.ID, pushWait)
	if !free {
		w.Header().Set("Retry-After", "30")
		writeErr(w, http.StatusTooManyRequests, "Für diesen Kunden wird gerade eine andere Zusammenfassung verarbeitet.")
		return
	}
	defer done()
	// Longer than a container waits: a connection that broke off must not keep the next one out.
	_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(pushRead))
	var sum model.Summary
	if !unzip(w, r) || !decodeSummary(w, r, &sum) {
		return
	}
	if err := s.C.Ingest(in.ID, sum, ip); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeErr(w, http.StatusNotFound, "Kunde nicht gefunden.")
			return
		}
		writeErr(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	// The answer brings the container the thresholds of the Zentrale (older versions ignore it).
	th, err := s.C.PolicyFor(in.ID)
	if err != nil {
		internalErr(w, "push: thresholds", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "details": s.C.WantsDetails(), "thresholds": th})
}

// ---- static ----

// static serves the web UI. Page paths (no dot) get index.html; fonts are cached for a
// year, everything else is revalidated.
func (s *Server) static() http.Handler {
	files := http.FileServerFS(s.Web)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			writeErr(w, http.StatusNotFound, "Unbekannter Pfad.")
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			writeErr(w, http.StatusMethodNotAllowed, "Methode nicht erlaubt.")
			return
		}
		p := strings.TrimPrefix(r.URL.Path, "/")
		if p == "" || !strings.Contains(p, ".") || strings.HasPrefix(p, "instances/") {
			r2 := r.Clone(r.Context())
			r2.URL.Path = "/"
			w.Header().Set("Cache-Control", "no-cache")
			files.ServeHTTP(w, r2)
			return
		}
		if strings.HasPrefix(p, "fonts/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		files.ServeHTTP(w, r)
	})
}
