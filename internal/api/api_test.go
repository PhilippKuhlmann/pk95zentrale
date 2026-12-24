package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"pk95zentrale/internal/core"
	"pk95zentrale/internal/metrics"
	"pk95zentrale/internal/model"
	"pk95zentrale/internal/store"
	"pk95zentrale/web"
)

func init() { hashIter = 1000 }

type tenv struct {
	s      *Server
	cookie *http.Cookie
}

func newTEnv(t *testing.T) *tenv {
	t.Helper()
	dir := t.TempDir()
	st, err := store.Open(filepath.Join(dir, "z.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	values, err := metrics.Open(filepath.Join(dir, metrics.DBFile))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { values.Close() })
	c, err := core.New(st, core.Options{Version: "test", DataDir: dir, Metrics: values})
	if err != nil {
		t.Fatal(err)
	}
	web := fstest.MapFS{"index.html": {Data: []byte("<html>")}}
	return &tenv{s: New(c, web, Options{})}
}

func (e *tenv) do(t *testing.T, method, path string, body any, hdr map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var rd *bytes.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	} else {
		rd = bytes.NewReader(nil)
	}
	req := httptest.NewRequest(method, path, rd)
	req.RemoteAddr = "192.0.2.1:1234"
	if e.cookie != nil {
		req.AddCookie(e.cookie)
	}
	if method != http.MethodGet {
		req.Header.Set("X-PK95", "1")
	}
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	e.s.ServeHTTP(w, req)
	return w
}

func (e *tenv) login(t *testing.T) {
	t.Helper()
	if err := os.WriteFile(SetupCodePath(e.s.C.Opt.DataDir), []byte("ABCD-EFGH\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	w := e.do(t, "POST", "/api/setup", map[string]string{"code": "abcd-efgh", "username": "admin", "password": "geheim-geheim"}, nil)
	if w.Code != 200 {
		t.Fatalf("setup: %d %s", w.Code, w.Body)
	}
	for _, c := range w.Result().Cookies() {
		if c.Name == cookieName {
			e.cookie = c
		}
	}
}

// Every route except the public ones and the push endpoint needs a session.
func TestRoutesNeedSession(t *testing.T) {
	e := newTEnv(t)
	for _, r := range e.s.routeList {
		if r.access != "session" {
			if r.access != "public" && r.access != "push" && r.access != "screen" {
				t.Errorf("unknown access %q for %s", r.access, r.pattern)
			}
			continue
		}
		method, path, _ := strings.Cut(r.pattern, " ")
		path = strings.NewReplacer("{id}", "x", "{dev}", "y").Replace(path)
		if w := e.do(t, method, path, map[string]any{}, nil); w.Code != http.StatusUnauthorized {
			t.Errorf("%s without session: %d", r.pattern, w.Code)
		}
	}
}

func TestPushFlow(t *testing.T) {
	e := newTEnv(t)
	e.login(t)
	w := e.do(t, "POST", "/api/instances", map[string]any{"name": "Kunde A", "mode": "push"}, nil)
	if w.Code != 200 {
		t.Fatalf("create: %d %s", w.Code, w.Body)
	}
	var created struct {
		Instance struct {
			ID string `json:"id"`
		} `json:"instance"`
		Token   string `json:"token"`
		PushURL string `json:"push_url"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &created)
	if created.Token == "" || !strings.HasSuffix(created.PushURL, "/api/v1/push") {
		t.Fatalf("create answer: %s", w.Body)
	}
	if strings.Contains(w.Body.String(), "token_hash") {
		t.Fatal("token hash leaked")
	}

	sum := model.Summary{Instance: "Kunde A GmbH", State: "warn", Counts: map[string]int{"warn": 1},
		Devices: []model.DeviceSummary{{ID: "d1", Name: "srv1", State: "warn", Enabled: true}}}
	cookie := e.cookie
	e.cookie = nil
	if w := e.do(t, "POST", "/api/v1/push", sum, map[string]string{"Authorization": "Bearer pk95z_wrong"}); w.Code != 401 {
		t.Fatalf("wrong token: %d", w.Code)
	}
	if w := e.do(t, "POST", "/api/v1/push", map[string]any{"x": 1}, map[string]string{"Authorization": "Bearer " + created.Token}); w.Code != 422 {
		t.Fatalf("no summary: %d %s", w.Code, w.Body)
	}
	if w := e.do(t, "POST", "/api/v1/push", sum, map[string]string{"Authorization": "Bearer " + created.Token}); w.Code != 200 {
		t.Fatalf("push: %d %s", w.Code, w.Body)
	}
	e.cookie = cookie

	w = e.do(t, "GET", "/api/overview", nil, nil)
	var ov core.Overview
	_ = json.Unmarshal(w.Body.Bytes(), &ov)
	if len(ov.Instances) != 1 || ov.Instances[0].State != "warn" || ov.Devices["warn"] != 1 {
		t.Fatalf("overview: %s", w.Body)
	}
	w = e.do(t, "GET", "/api/instances/"+created.Instance.ID, nil, nil)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"srv1"`) {
		t.Fatalf("detail: %d %s", w.Code, w.Body)
	}
	w = e.do(t, "GET", "/api/devices", nil, nil)
	if !strings.Contains(w.Body.String(), `"instance_name":"Kunde A"`) {
		t.Fatalf("devices: %s", w.Body)
	}
	// deactivated instances may not push
	if w := e.do(t, "PUT", "/api/instances/"+created.Instance.ID, map[string]any{"name": "Kunde A", "mode": "push", "enabled": false}, nil); w.Code != 200 {
		t.Fatalf("disable: %d %s", w.Code, w.Body)
	}
	e.cookie = nil
	if w := e.do(t, "POST", "/api/v1/push", sum, map[string]string{"Authorization": "Bearer " + created.Token}); w.Code != 403 {
		t.Fatalf("push disabled: %d", w.Code)
	}
}

// The login page shows the drawings, so they are served without a session.
func TestLoginDrawingsArePublic(t *testing.T) {
	e := newTEnv(t)
	e.s = New(e.s.C, web.FS, Options{})
	for _, p := range []string{"/ui/plans/zentrale.svg", "/ui/plans/zentrale-dark.svg", "/ui/logos/zentrale.svg"} {
		w := e.do(t, "GET", p, nil, nil)
		if w.Code != http.StatusOK || w.Header().Get("Content-Type") != "image/svg+xml" || !strings.HasPrefix(w.Body.String(), "<svg") {
			t.Errorf("%s: %d %q", p, w.Code, w.Header().Get("Content-Type"))
		}
		if got := w.Header().Get("Content-Security-Policy"); got != csp {
			t.Errorf("%s: CSP %q", p, got)
		}
	}
}

func TestMutationsNeedCSRFHeader(t *testing.T) {
	e := newTEnv(t)
	e.login(t)
	req := httptest.NewRequest("POST", "/api/instances", strings.NewReader(`{"mode":"push"}`))
	req.AddCookie(e.cookie)
	w := httptest.NewRecorder()
	e.s.ServeHTTP(w, req)
	if w.Code != http.StatusForbidden {
		t.Fatalf("without X-PK95: %d", w.Code)
	}
}

func TestSettingsRedactSecrets(t *testing.T) {
	e := newTEnv(t)
	e.login(t)
	w := e.do(t, "PUT", "/api/settings", map[string]any{"notify": map[string]any{"hook_enabled": true, "hook_url": "https://ntfy.example/x", "hook_token": "geheim"}}, nil)
	if w.Code != 200 || strings.Contains(w.Body.String(), "geheim") || !strings.Contains(w.Body.String(), `"has_hook_token":true`) {
		t.Fatalf("put: %d %s", w.Code, w.Body)
	}
	// a section without the token keeps it
	w = e.do(t, "PUT", "/api/settings", map[string]any{"notify": map[string]any{"hook_enabled": true, "hook_url": "https://ntfy.example/y"}}, nil)
	if !strings.Contains(w.Body.String(), `"has_hook_token":true`) {
		t.Fatalf("token lost: %s", w.Body)
	}
	w = e.do(t, "PUT", "/api/settings", map[string]any{"general": map[string]any{"public_url": "ftp://x"}}, nil)
	if w.Code != 422 || !strings.Contains(w.Body.String(), "general.public_url") {
		t.Fatalf("validation: %d %s", w.Code, w.Body)
	}
}
