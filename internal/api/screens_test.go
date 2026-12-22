package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"pk95zentrale/internal/core"
	"pk95zentrale/internal/model"
	"pk95zentrale/internal/store"
)

func decodeInto(t *testing.T, body []byte, v any) {
	t.Helper()
	if err := json.Unmarshal(body, v); err != nil {
		t.Fatalf("%v: %s", err, body)
	}
}

func TestScreenFlow(t *testing.T) {
	e := newTEnv(t)
	e.login(t)
	w := e.do(t, "POST", "/api/instances", map[string]any{"name": "Geheim GmbH", "mode": "push"}, nil)
	var inst struct {
		Instance struct {
			ID string `json:"id"`
		} `json:"instance"`
		Token string `json:"token"`
	}
	decodeInto(t, w.Body.Bytes(), &inst)
	push := map[string]string{"Authorization": "Bearer " + inst.Token}
	sum := model.Summary{Instance: "Geheim GmbH", State: "crit", Counts: map[string]int{"crit": 1},
		Devices: []model.DeviceSummary{{ID: "d", Name: "geheim-srv", Type: "agent", State: "crit", Enabled: true}},
		Alerts:  []model.Alert{{ID: 1, DeviceID: "d", DeviceName: "geheim-srv", CheckKey: "cpu", CheckName: "CPU", Severity: "crit", Started: 1}}}
	if w = e.do(t, "POST", "/api/v1/push", sum, push); w.Code != 200 {
		t.Fatal(w.Body)
	}

	board := func(name string) core.Board {
		w := e.do(t, "POST", "/api/dashboards", map[string]any{"name": name, "template": "overview"}, nil)
		var b core.Board
		decodeInto(t, w.Body.Bytes(), &b)
		if w.Code != 200 || len(b.Tiles) == 0 {
			t.Fatalf("board: %d %s", w.Code, w.Body)
		}
		return b
	}
	shown, other := board("Geheim GmbH heute"), board("Anderes")
	type reply struct {
		Screens []store.Screen `json:"screens"`
		Path    string         `json:"path"`
	}
	var r reply
	w = e.do(t, "POST", "/api/screens", map[string]any{"name": "Flur Geheim GmbH", "boards": []string{shown.ID}, "seconds": 30, "theme": "dark", "anonymous": true}, nil)
	decodeInto(t, w.Body.Bytes(), &r)
	secret, found := strings.CutPrefix(r.Path, "/screen#")
	if w.Code != 200 || !found || len(secret) != 24 {
		t.Fatalf("screen: %d %s", w.Code, w.Body)
	}
	if b := e.do(t, "GET", "/api/screens", nil, nil).Body.String(); strings.Contains(b, secret) || strings.Contains(b, "path") {
		t.Fatalf("secret shown again: %s", b)
	}

	cookie := e.cookie
	e.cookie = nil // a TV has no account
	tv := func(path, secret string) (int, string) {
		w := e.do(t, "GET", path, nil, map[string]string{"Authorization": "Bearer " + secret})
		return w.Code, w.Body.String()
	}
	code, body := tv("/api/screen", secret)
	if code != 200 || !strings.Contains(body, `"crit":1`) || !strings.Contains(body, "Kunde 1 heute") || !strings.Contains(body, "Flur Kunde 1") || strings.Contains(body, "Geheim") {
		t.Fatalf("config: %d %s", code, body)
	}
	code, data := tv("/api/screen/boards/"+shown.ID, secret)
	if code != 200 || !strings.Contains(data, "Kunde 1") {
		t.Fatalf("data: %d %s", code, data)
	}
	// the dashboard has names, the screen is anonymous: no name may reach the TV
	if s := strings.ToLower(body + data); strings.Contains(s, "geheim") {
		t.Fatalf("name on an anonymous screen: %s", s)
	}
	for path, want := range map[string]int{"/api/screen/boards/" + other.ID: 404, "/api/overview": 401, "/api/dashboards/" + shown.ID + "/data": 401, "/api/instances": 401} {
		if code, _ := tv(path, secret); code != want {
			t.Errorf("%s with the secret of a screen: %d, want %d", path, code, want)
		}
	}
	for _, bad := range []string{"", "falsch", inst.Token} {
		if code, _ := tv("/api/screen", bad); code != http.StatusUnauthorized {
			t.Errorf("secret %q: %d", bad, code)
		}
	}
	if code := e.do(t, "POST", "/api/v1/push", sum, map[string]string{"Authorization": "Bearer " + secret}).Code; code != 401 {
		t.Errorf("push with the secret of a screen: %d", code)
	}

	// a new link ends the old one, a deleted dashboard only disappears
	e.cookie = cookie
	var r2 reply
	id := "1"
	decodeInto(t, e.do(t, "POST", "/api/screens/"+id+"/link", nil, nil).Body.Bytes(), &r2)
	fresh := strings.TrimPrefix(r2.Path, "/screen#")
	if code, _ := tv("/api/screen", secret); code != 401 {
		t.Errorf("old link: %d", code)
	}
	if w := e.do(t, "DELETE", "/api/dashboards/"+shown.ID, nil, nil); w.Code != 200 {
		t.Fatal(w.Body)
	}
	if code, body := tv("/api/screen", fresh); code != 200 || !strings.Contains(body, `"boards":[]`) {
		t.Errorf("without its dashboard: %d %s", code, body)
	}
	if w := e.do(t, "DELETE", "/api/screens/"+id, nil, nil); w.Code != 200 {
		t.Fatal(w.Body)
	}
	if code, _ := tv("/api/screen", fresh); code != 401 {
		t.Errorf("deleted screen: %d", code)
	}
}

func TestPushHandsOverThresholds(t *testing.T) {
	e := newTEnv(t)
	e.login(t)
	var inst struct {
		Instance struct {
			ID string `json:"id"`
		} `json:"instance"`
		Token string `json:"token"`
	}
	decodeInto(t, e.do(t, "POST", "/api/instances", map[string]any{"name": "A", "mode": "push"}, nil).Body.Bytes(), &inst)
	push := func() model.CentralThresholds {
		w := e.do(t, "POST", "/api/v1/push", model.Summary{State: "ok", Counts: map[string]int{"ok": 0}}, map[string]string{"Authorization": "Bearer " + inst.Token})
		var r struct {
			OK         bool                    `json:"ok"`
			Thresholds model.CentralThresholds `json:"thresholds"`
		}
		decodeInto(t, w.Body.Bytes(), &r)
		if w.Code != 200 || !r.OK || r.Thresholds.Rev == "" || r.Thresholds.List == nil {
			t.Fatalf("push: %d %s", w.Code, w.Body)
		}
		return r.Thresholds
	}
	if p := push(); len(p.List) != 0 {
		t.Fatalf("without central thresholds: %+v", p)
	}
	put := func(path string, body any, want int) string {
		w := e.do(t, "PUT", path, body, nil)
		if w.Code != want {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body)
		}
		return w.Body.String()
	}
	put("/api/settings", map[string]any{"thresholds": []any{map[string]any{"metric": "disk.usage", "warn": 80, "crit": 90}}}, 200)
	put("/api/settings", map[string]any{"general": map[string]any{"name": "Z"}}, 200) // another section keeps them
	put("/api/instances/"+inst.Instance.ID+"/thresholds", map[string]any{"thresholds": []any{map[string]any{"metric": "cpu.usage", "warn": 70}}}, 200)
	if p := push(); len(p.List) != 2 || *p.List[0].Crit != 90 || *p.List[1].Warn != 70 {
		t.Fatalf("handed over: %+v", p)
	}
	if b := put("/api/settings", map[string]any{"thresholds": []any{map[string]any{"metric": "disk.usage"}}}, 422); !strings.Contains(b, "thresholds.0.warn") {
		t.Fatalf("field errors: %s", b)
	}
	put("/api/settings", map[string]any{"thresholds": []any{}}, 200)
	if p := push(); len(p.List) != 1 {
		t.Fatalf("after emptying: %+v", p)
	}
}
