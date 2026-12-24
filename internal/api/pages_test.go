package api

import (
	"net/http"
	"net/http/httptest"
	"regexp"
	"strconv"
	"strings"
	"testing"

	"pk95zentrale/web"
)

func webEnv(t *testing.T) *tenv {
	t.Helper()
	e := newTEnv(t)
	e.s = New(e.s.C, web.FS, Options{})
	return e
}

var html = map[string]string{"Accept": "text/html,*/*"}

// checkErrorPage: a German page in the design of the UI, with the CSP and with one way on.
func checkErrorPage(t *testing.T, w *httptest.ResponseRecorder, code int, title, button string) {
	t.Helper()
	body := w.Body.String()
	if w.Code != code || !strings.HasPrefix(w.Header().Get("Content-Type"), "text/html") {
		t.Fatalf("%d %q: %s", w.Code, w.Header().Get("Content-Type"), body)
	}
	for _, want := range []string{`data-error-page="` + strconv.Itoa(code) + `"`, "<h1>" + title + "</h1>", ">" + button + "</a>", `class="pk-sheet"`} {
		if !strings.Contains(body, want) {
			t.Errorf("%d: %q is missing in %s", code, want, body)
		}
	}
	if w.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("%d: Cache-Control %q", code, w.Header().Get("Cache-Control"))
	}
}

func TestErrorPage404(t *testing.T) {
	e := webEnv(t)
	for _, p := range []string{"/gibts-nicht", "/index.html", "/ui", "/ui/", "/style.css", "/embed.go", "/devices/x"} {
		checkErrorPage(t, e.do(t, "GET", p, nil, html), http.StatusNotFound, "Diese Seite gibt es nicht", "Zur Übersicht")
	}
	// the API keeps its JSON
	w := e.do(t, "GET", "/api/gibts-nicht", nil, html)
	if w.Code != http.StatusNotFound || !strings.HasPrefix(w.Header().Get("Content-Type"), "application/json") {
		t.Errorf("API: %d %q", w.Code, w.Header().Get("Content-Type"))
	}
}

func TestErrorPage500(t *testing.T) {
	answer := func(path string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", path, nil)
		r.Header.Set("Accept", "text/html")
		w := httptest.NewRecorder()
		func() {
			defer recovered(w, r)
			panic("secret detail")
		}()
		if strings.Contains(w.Body.String(), "secret") {
			t.Errorf("%s: the answer names the reason: %s", path, w.Body)
		}
		return w
	}
	checkErrorPage(t, answer("/devices"), http.StatusInternalServerError, "Da ist etwas schiefgelaufen", "Neu laden")
	if w := answer("/api/overview"); w.Code != http.StatusInternalServerError || !strings.HasPrefix(w.Header().Get("Content-Type"), "application/json") {
		t.Errorf("API: %d %q", w.Code, w.Header().Get("Content-Type"))
	}
}

// Every address of the UI answers with index.html, also when it is opened directly.
func TestPagesOfTheUI(t *testing.T) {
	e := webEnv(t)
	for _, p := range []string{"/", "/devices", "/alerts", "/events", "/screens", "/screen", "/thresholds", "/settings", "/dashboards", "/dashboards/abc", "/tv/abc",
		"/instances", "/instances/abc", "/instances/abc/devices/1", "/instances/abc/devices/1/checks/disk%3A%2Fvar%2Flib"} {
		w := e.do(t, "GET", p, nil, html)
		if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "/app.js?v=") || w.Header().Get("Cache-Control") != "no-cache" {
			t.Errorf("%s: %d, Cache-Control %q", p, w.Code, w.Header().Get("Cache-Control"))
		}
		if got := w.Header().Get("Content-Security-Policy"); got != csp {
			t.Errorf("%s: CSP %q", p, got)
		}
	}
}

// After an update the browser never shows old files: their address carries a hash of all files,
// only that address may be cached.
func TestFilesCarryTheVersion(t *testing.T) {
	e := webEnv(t)
	index := e.do(t, "GET", "/", nil, html).Body.String()
	files := regexp.MustCompile(`(?:src|href)="(/[^"]+\?v=[0-9a-f]{12})"`).FindAllStringSubmatch(index, -1)
	if len(files) < 10 || strings.Contains(index, "?v=0\"") {
		t.Fatalf("%d versioned files in %s", len(files), index)
	}
	for _, f := range files {
		if w := e.do(t, "GET", f[1], nil, nil); w.Code != http.StatusOK || !strings.Contains(w.Header().Get("Cache-Control"), "immutable") {
			t.Errorf("%s: %d, Cache-Control %q", f[1], w.Code, w.Header().Get("Cache-Control"))
		}
		plain, _, _ := strings.Cut(f[1], "?")
		for _, p := range []string{plain, plain + "?v=000000000000"} {
			if got := e.do(t, "GET", p, nil, nil).Header().Get("Cache-Control"); got != "no-cache" {
				t.Errorf("%s: Cache-Control %q", p, got)
			}
		}
	}
}
