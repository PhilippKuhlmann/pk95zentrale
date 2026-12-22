// Package api serves the JSON API of the web UI, the push endpoint for the PK95 Monitoring
// containers and the embedded web UI.
package api

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"pk95zentrale/internal/core"
	"pk95zentrale/internal/model"
	"pk95zentrale/internal/store"
)

const (
	cookieName = "pk95zen_session"
	sessionTTL = 7 * 24 * time.Hour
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
}

// Server is the HTTP handler.
type Server struct {
	C   *core.Core
	Web fs.FS
	Opt Options

	mux *http.ServeMux

	limMu sync.Mutex
	hits  map[string]*window     // requests of screens per IP
	fails map[string][]time.Time // failed logins, setup codes and push tokens per IP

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
	s := &Server{C: c, Web: web, Opt: opt, mux: http.NewServeMux(), fails: map[string][]time.Time{}, hits: map[string]*window{}}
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
	pub("POST /api/login", s.login)
	pub("POST /api/logout", s.logout)
	pub("POST /api/setup", s.setup)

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
		m.Handle(pattern, s.auth(h))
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
	a("GET /api/instances/{id}/devices/{dev}", s.remoteDevice)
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

const tooMany = "Zu viele Fehlversuche. Bitte 15 Minuten warten."

// limited reports whether ip had 10 failures in the last 15 minutes.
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
	return len(keep) >= 10
}

func (s *Server) failed(ip string) {
	s.limMu.Lock()
	defer s.limMu.Unlock()
	now := time.Now()
	if len(s.fails) >= 10000 {
		for k, list := range s.fails {
			if len(list) == 0 || now.Sub(list[len(list)-1]) >= 15*time.Minute {
				delete(s.fails, k)
			}
		}
	}
	list := append(s.fails[ip], now)
	if len(list) > 20 {
		list = list[len(list)-20:]
	}
	s.fails[ip] = list
}

// ---- auth ----

type ctxKey struct{}

// auth requires a session; mutating requests also need the header X-PK95: 1 (a custom
// header forces a CORS preflight, so other sites cannot send them).
func (s *Server) auth(next http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(cookieName)
		if err != nil {
			writeErr(w, http.StatusUnauthorized, "Bitte anmelden.")
			return
		}
		u, err := s.C.St.SessionUser(c.Value)
		if err != nil {
			writeErr(w, http.StatusUnauthorized, "Sitzung abgelaufen, bitte neu anmelden.")
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Header.Get("X-PK95") != "1" {
			writeErr(w, http.StatusForbidden, "Anfrage abgelehnt.")
			return
		}
		next(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, u)))
	})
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
	n, _ := s.C.St.UserCount()
	resp := map[string]any{"setup": n == 0, "version": s.C.Opt.Version, "name": s.C.Name(), "demo": s.C.Opt.Demo}
	if s.C.Opt.PublicDemo {
		resp["public_demo"] = s.demoInfo()
	}
	if c, err := r.Cookie(cookieName); err == nil {
		if u, err := s.C.St.SessionUser(c.Value); err == nil {
			resp["user"] = u.Username
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

// secureCookie: HTTPS directly, or plain HTTP behind a reverse proxy that terminated HTTPS.
func (s *Server) secureCookie(r *http.Request) bool {
	return s.Opt.Secure || (s.fromProxy(r) && strings.EqualFold(firstValue(r.Header.Get("X-Forwarded-Proto")), "https"))
}

func (s *Server) startSession(w http.ResponseWriter, r *http.Request, userID int64) error {
	tok := randomToken(32)
	if err := s.C.St.CreateSession(tok, userID, sessionTTL); err != nil {
		return err
	}
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: tok, Path: "/", HttpOnly: true, Secure: s.secureCookie(r),
		SameSite: http.SameSiteStrictMode, MaxAge: int(sessionTTL.Seconds())})
	return nil
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	ip := s.clientIP(r)
	if s.limited(ip) {
		writeErr(w, http.StatusTooManyRequests, tooMany)
		return
	}
	var req struct{ Username, Password string }
	if !decode(w, r, &req) {
		return
	}
	u, err := s.C.St.UserByName(strings.TrimSpace(req.Username))
	hash := u.Hash
	if err != nil {
		hash = dummyHash()
	}
	if !checkPassword(hash, req.Password) || err != nil {
		s.failed(ip)
		time.Sleep(400 * time.Millisecond)
		writeErr(w, http.StatusUnauthorized, "Benutzername oder Passwort falsch.")
		return
	}
	if err := s.startSession(w, r, u.ID); err != nil {
		internalErr(w, "login: session", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": u.Username})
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
	ip := s.clientIP(r)
	if s.limited(ip) {
		writeErr(w, http.StatusTooManyRequests, tooMany)
		return
	}
	var req struct{ Code, Username, Password string }
	if !decode(w, r, &req) {
		return
	}
	s.setupMu.Lock()
	defer s.setupMu.Unlock()
	n, err := s.C.St.UserCount()
	if err != nil {
		internalErr(w, "setup: user count", err)
		return
	}
	if n > 0 {
		writeErr(w, http.StatusConflict, "Die Einrichtung ist bereits abgeschlossen.")
		return
	}
	code := s.setupCode()
	if code == "" || subtle.ConstantTimeCompare([]byte(strings.ToUpper(strings.TrimSpace(req.Code))), []byte(code)) != 1 {
		s.failed(ip)
		fieldErrs(w, map[string]string{"code": "Einrichtungscode stimmt nicht. Er steht im Protokoll des Containers (docker logs) und in der Datei setup-code im Datenverzeichnis."})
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
		internalErr(w, "setup: hash", err)
		return
	}
	id, err := s.C.St.CreateUser(req.Username, hash)
	if err != nil {
		internalErr(w, "setup: create user", err)
		return
	}
	_ = os.Remove(SetupCodePath(s.C.Opt.DataDir))
	_ = s.startSession(w, r, id)
	s.C.Event("info", "System", "Einrichtung abgeschlossen", "Konto „"+req.Username+"“ angelegt.", "", false)
	writeJSON(w, http.StatusOK, map[string]any{"user": req.Username})
}

func (s *Server) changePassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Old string `json:"old"`
		New string `json:"new"`
	}
	if !decode(w, r, &req) {
		return
	}
	ip := s.clientIP(r)
	if s.limited(ip) {
		writeErr(w, http.StatusTooManyRequests, tooMany)
		return
	}
	u := currentUser(r)
	if !checkPassword(u.Hash, req.Old) {
		s.failed(ip)
		fieldErrs(w, map[string]string{"old": "Aktuelles Passwort stimmt nicht."})
		return
	}
	if m := validPassword(req.New); m != "" {
		fieldErrs(w, map[string]string{"new": m})
		return
	}
	hash, err := hashPassword(req.New)
	if err != nil {
		internalErr(w, "password: hash", err)
		return
	}
	c, _ := r.Cookie(cookieName)
	if err := s.C.St.SetPassword(u.ID, hash, c.Value); err != nil {
		internalErr(w, "password: store", err)
		return
	}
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
	var sum model.Summary
	if !decodeLimit(w, r, &sum, core.MaxSummary) {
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
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "thresholds": th})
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
