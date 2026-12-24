package api

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"pk95zentrale/internal/core"
	"pk95zentrale/internal/metrics"
	"pk95zentrale/internal/store"
)

func newDemoEnv(t *testing.T, opt Options) (*tenv, string) {
	t.Helper()
	db := filepath.Join(t.TempDir(), "z.db")
	st, err := store.Open(db)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	values, err := metrics.Open(filepath.Join(filepath.Dir(db), metrics.DBFile))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { values.Close() })
	c, err := core.New(st, core.Options{Version: "test", DataDir: filepath.Dir(db), Demo: true, PublicDemo: true, Metrics: values})
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	c.Now = func() time.Time { return now }
	if err := CreateDemoUser(st); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	if err := c.StartDemo(ctx); err != nil {
		t.Fatal(err)
	}
	return &tenv{s: New(c, fstest.MapFS{"index.html": {Data: []byte("<html>")}}, opt)}, db
}

func (e *tenv) demoLogin(t *testing.T) {
	t.Helper()
	w := e.do(t, "POST", "/api/login", map[string]string{"username": DemoUser, "password": DemoPassword}, nil)
	if w.Code != 200 {
		t.Fatalf("login: %d %s", w.Code, w.Body)
	}
	e.cookie = w.Result().Cookies()[0]
}

// dump is the content of all tables except the sessions (signing in is allowed).
func dump(t *testing.T, path string) string {
	t.Helper()
	db, err := sql.Open("sqlite", "file:"+path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var b strings.Builder
	for _, table := range []string{"settings", "objects", "users", "events", "statuses", "history", "alerts"} {
		rows, err := db.Query("SELECT * FROM " + table)
		if err != nil {
			t.Fatal(err)
		}
		cols, _ := rows.Columns()
		vals, ptrs := make([]any, len(cols)), make([]any, len(cols))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		for rows.Next() {
			if err := rows.Scan(ptrs...); err != nil {
				t.Fatal(err)
			}
			fmt.Fprintln(&b, table, vals)
		}
		rows.Close()
	}
	return b.String()
}

func TestDemoLocksEveryWriteRoute(t *testing.T) {
	e, db := newDemoEnv(t, Options{})
	e.demoLogin(t)
	inst := e.s.C.Rows()[0].ID
	pages := []string{"/api/overview", "/api/settings", "/api/instances/" + inst}
	look := func() string {
		out := dump(t, db)
		for _, p := range pages {
			out += e.do(t, "GET", p, nil, nil).Body.String()
		}
		return out
	}
	before := look()

	locked := func(method, path string, body any) {
		t.Helper()
		// signed in, with the CSRF header and a bearer token: only the lock is left to refuse
		w := e.do(t, method, path, body, map[string]string{"X-PK95": "1", "Authorization": "Bearer pk95z_x"})
		if w.Code != http.StatusForbidden || strings.TrimSpace(w.Body.String()) != `{"error":"In der Demo nicht möglich."}` {
			t.Errorf("%s %s: %d %s", method, path, w.Code, w.Body)
		}
	}
	n := 0
	for _, r := range e.s.routeList {
		method, path, _ := strings.Cut(r.pattern, " ")
		if method == "GET" || path == "/api/login" || path == "/api/logout" {
			continue
		}
		n++
		locked(method, strings.NewReplacer("{id}", inst, "{dev}", "y").Replace(path),
			map[string]any{"mode": "push", "name": "X", "until": time.Now().Unix() + 3600, "general": map[string]any{"name": "X"}})
	}
	if n < 12 {
		t.Fatalf("only %d write routes checked", n)
	}
	// locked by default: also what is no route (yet) and other spellings of the open ones
	for _, x := range []string{"POST /api/new", "PATCH /api/instances/" + inst, "DELETE /", "OPTIONS /api/settings", "PUT /api/login", "POST /api//login", "POST /api/login/"} {
		method, path, _ := strings.Cut(x, " ")
		locked(method, path, nil)
	}
	if look() != before {
		t.Fatal("data changed")
	}
	if w := e.do(t, "POST", "/api/logout", nil, nil); w.Code != 200 {
		t.Fatalf("logout: %d", w.Code)
	}
}

func TestLockOnlyInPublicDemo(t *testing.T) {
	e := newTEnv(t)
	e.login(t)
	if w := e.do(t, "POST", "/api/instances", map[string]any{"mode": "push"}, nil); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if b := e.do(t, "GET", "/api/session", nil, nil).Body.String(); strings.Contains(b, "public_demo") || strings.Contains(b, DemoPassword) {
		t.Fatalf("session: %s", b)
	}
}

// What visitors can read holds no real addresses and nothing about the server.
func TestDemoShowsExampleDataOnly(t *testing.T) {
	e, _ := newDemoEnv(t, Options{})
	if b := e.do(t, "GET", "/api/session", nil, nil).Body.String(); !strings.Contains(b, DemoPassword) || !strings.Contains(b, `"setup":false`) {
		t.Fatalf("session: %s", b)
	}
	e.demoLogin(t)
	paths := []string{"/api/overview", "/api/instances", "/api/devices", "/api/alerts", "/api/alerts?state=all&limit=500", "/api/events", "/api/settings", "/api/system", "/api/thresholds", "/api/dashboards", "/api/screens", "/api/instances?stats=1"}
	boards, _ := e.s.C.Boards()
	for _, b := range boards {
		paths = append(paths, "/api/dashboards/"+b.ID+"/data", "/api/dashboards/"+b.ID+"/screen")
	}
	if len(boards) < 4 {
		t.Errorf("%d sample dashboards", len(boards))
	}
	for _, d := range e.s.C.Devices() {
		paths = append(paths, "/api/instances/"+d.InstanceID+"/devices/"+d.ID)
	}
	for _, r := range e.s.C.Rows() {
		paths = append(paths, "/api/instances/"+r.ID, "/api/instances/"+r.ID+"/timeline")
	}
	real := regexp.MustCompile(`(?i)\b(10|192\.168|172\.(1[6-9]|2\d|3[01])|127)\.\d+\.\d+|\b[a-z0-9-]+\.(de|com|net|org|local)\b|token_hash`)
	for _, p := range paths {
		w := e.do(t, "GET", p, nil, nil)
		if w.Code != 200 {
			t.Errorf("%s: %d %s", p, w.Code, w.Body)
		}
		if m := real.FindString(w.Body.String()); m != "" {
			t.Errorf("%s shows %q", p, m)
		}
		if strings.Contains(w.Body.String(), e.s.C.Opt.DataDir) {
			t.Errorf("%s shows the data directory", p)
		}
	}
}

func TestClientIPTrustedProxies(t *testing.T) {
	proxies, err := ParseTrustedProxies(" 203.0.113.7, 10.0.0.0/8 ,2001:db8::/32,")
	if err != nil || len(proxies) != 3 {
		t.Fatal(proxies, err)
	}
	for _, bad := range []string{"proxy", "10.0.0.0/40", "1.2.3"} {
		if _, err := ParseTrustedProxies(bad); err == nil {
			t.Errorf("%q accepted", bad)
		}
	}
	for _, c := range []struct {
		name, peer string
		xff        []string
		want       string
	}{
		{"behind the proxy", "10.0.0.2", []string{"198.51.100.1"}, "198.51.100.1"},
		{"claimed addresses on the left do not count", "10.0.0.2", []string{"1.1.1.1, 198.51.100.1"}, "198.51.100.1"},
		{"chain of proxies", "203.0.113.7", []string{"198.51.100.1, 10.0.0.9, 10.0.0.8"}, "198.51.100.1"},
		{"several headers", "10.0.0.2", []string{"1.1.1.1", "198.51.100.1"}, "198.51.100.1"},
		{"IPv6", "2001:db8::1", []string{"2001:DB9::5"}, "2001:db9::5"},
		{"mapped IPv4 peer", "::ffff:10.0.0.2", []string{"::ffff:198.51.100.1"}, "198.51.100.1"},
		{"untrusted peer", "192.168.1.5", []string{"198.51.100.1"}, "192.168.1.5"},
		{"no header", "10.0.0.2", nil, "10.0.0.2"},
		{"empty header", "10.0.0.2", []string{""}, "10.0.0.2"},
		{"invalid header", "10.0.0.2", []string{"198.51.100.1, unknown"}, "10.0.0.2"},
		{"only proxies", "10.0.0.2", []string{"10.0.0.3"}, "10.0.0.2"},
	} {
		for _, secure := range []bool{false, true} {
			s := &Server{Opt: Options{Secure: secure, TrustedProxies: proxies}}
			r := httptest.NewRequest("GET", "/", nil)
			r.RemoteAddr = "[" + c.peer + "]:1234"
			r.Header["X-Forwarded-For"] = c.xff
			if got := s.clientIP(r); got != c.want {
				t.Errorf("%s: %s, want %s", c.name, got, c.want)
			}
		}
	}
	// not configured: as before, the last entry from a private peer
	s := &Server{}
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "192.168.1.5:1234"
	r.Header.Set("X-Forwarded-For", "1.1.1.1, 198.51.100.1")
	if got := s.clientIP(r); got != "198.51.100.1" {
		t.Errorf("without setting: %s", got)
	}
}

// All visitors share the account: the limit of one must not lock out the next.
func TestDemoVisitorsDoNotLockEachOtherOut(t *testing.T) {
	proxies, _ := ParseTrustedProxies("192.0.2.1") // the peer of tenv.do
	e, _ := newDemoEnv(t, Options{TrustedProxies: proxies})
	try := func(visitor, password string) int {
		return e.do(t, "POST", "/api/login", map[string]string{"username": DemoUser, "password": password}, map[string]string{"X-Forwarded-For": visitor}).Code
	}
	for range 10 {
		if c := try("198.51.100.1", "falsch"); c != http.StatusUnauthorized {
			t.Fatalf("wrong password: %d", c)
		}
	}
	if c := try("198.51.100.1", DemoPassword); c != http.StatusTooManyRequests {
		t.Errorf("limit of the first visitor: %d", c)
	}
	if c := try("198.51.100.2", DemoPassword); c != http.StatusOK {
		t.Errorf("second visitor: %d", c)
	}
}

// What the public demo refuses is a page for a browser that opens an address of the UI and JSON
// for the API.
func TestErrorPage403(t *testing.T) {
	e, _ := newDemoEnv(t, Options{})
	checkErrorPage(t, e.do(t, "POST", "/instances", nil, html), http.StatusForbidden, "Kein Zugriff", "Zur Übersicht")
	if w := e.do(t, "POST", "/api/instances", nil, html); w.Code != http.StatusForbidden || !strings.HasPrefix(w.Header().Get("Content-Type"), "application/json") {
		t.Errorf("API: %d %q", w.Code, w.Header().Get("Content-Type"))
	}
}
