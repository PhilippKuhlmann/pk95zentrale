package api

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"pk95zentrale/internal/core"
	"pk95zentrale/internal/model"
)

func TestPushDetails(t *testing.T) {
	e := newTEnv(t)
	e.login(t)
	in, token, errs, err := e.s.C.SaveInstance(model.Instance{Name: "Kunde", Mode: model.ModePush, Enabled: true})
	if err != nil || len(errs) > 0 {
		t.Fatal(err, errs)
	}
	push := func(body []byte, enc string) *httptest.ResponseRecorder {
		t.Helper()
		if enc == "gzip" {
			var b bytes.Buffer
			zw := gzip.NewWriter(&b)
			_, _ = zw.Write(body)
			_ = zw.Close()
			body = b.Bytes()
		}
		r := httptest.NewRequest("POST", "/api/v1/push", bytes.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+token)
		if enc != "" {
			r.Header.Set("Content-Encoding", strings.TrimPrefix(enc, "broken "))
		}
		w := httptest.NewRecorder()
		e.s.ServeHTTP(w, r)
		return w
	}
	now := time.Now().Unix()
	body, _ := json.Marshal(model.Summary{Instance: "K", State: "ok", Devices: []model.DeviceSummary{{ID: "d1", Name: "srv", Enabled: true, State: "ok"}},
		Details: []model.DeviceDetail{{ID: "d1", Name: "srv", Checks: []model.CheckDetail{{Key: "cpu", Name: "CPU", State: "ok",
			Values: []model.Value{{Name: "cpu.usage", Unit: "%", Value: 42, Time: now - 5}}}}}}})
	if w := push(body, "gzip"); w.Code != 200 || !strings.Contains(w.Body.String(), `"details":true`) {
		t.Fatalf("push: %d %s", w.Code, w.Body)
	}
	for enc, want := range map[string]int{"broken gzip": 400, "br": 415} {
		if w := push(body, enc); w.Code != want {
			t.Errorf("%s: %d %s", enc, w.Code, w.Body)
		}
	}
	// a small body that unpacks to more than the limit
	if w := push(append(append([]byte(`{"instance":"`), bytes.Repeat([]byte("a"), core.MaxSummary)...), `"}`...), "gzip"); w.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("bomb: %d %s", w.Code, w.Body)
	}
	// one with millions of empty entries, which take a hundred times as much memory
	if w := push([]byte(`{"instance":"K","state":"ok","details":[{}`+strings.Repeat(",{}", 5_000_000)+`]}`), "gzip"); w.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("empty entries: %d %s", w.Code, w.Body)
	}
	// a second one of the same customer while one is being taken in
	done, ok := e.s.pushing.enter(t.Context(), in.ID, 0)
	if !ok {
		t.Fatal("still busy")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Millisecond)
	defer cancel()
	r := httptest.NewRequest("POST", "/api/v1/push", bytes.NewReader(body)).WithContext(ctx)
	r.Header.Set("Authorization", "Bearer "+token)
	second := httptest.NewRecorder()
	e.s.ServeHTTP(second, r)
	if second.Code != http.StatusTooManyRequests || second.Header().Get("Retry-After") == "" {
		t.Errorf("second push: %d %v", second.Code, second.Header())
	}
	done()
	if w := push(body, ""); w.Code != 200 {
		t.Errorf("after it: %d %s", w.Code, w.Body)
	}

	var v core.DeviceView
	w := e.do(t, "GET", "/api/instances/"+in.ID+"/devices/d1", nil, nil)
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil || len(v.Parts) != 1 {
		t.Fatalf("device: %d %s", w.Code, w.Body)
	}
	dev := "/api/instances/" + in.ID + "/devices/d1"
	for path, want := range map[string]string{"/series": `"last_value":42`, "/sparks": "42]", "/metrics?range=1h&series=1": ",42,42,42]", "/alerts": `"alerts":[]`} {
		if w := e.do(t, "GET", dev+path, nil, nil); w.Code != 200 || !strings.Contains(w.Body.String(), want) {
			t.Errorf("%s: %d %s", path, w.Code, w.Body)
		}
	}
	from, to := strconv.FormatInt(now-7200, 10), strconv.FormatInt(now, 10)
	for q, want := range map[string]int{"range=1h&series=x": 400, "range=2h&series=1": 400, "series=1": 400, "range=1h&series=1" + strings.Repeat(",1", 16): 400,
		"from=" + from + "&to=" + to + "&series=1": 200, "from=" + to + "&to=" + from + "&series=1": 400, "from=1&to=" + to + "&series=1": 400} {
		if w := e.do(t, "GET", dev+"/metrics?"+q, nil, nil); w.Code != want {
			t.Errorf("%s: %d", q, w.Code)
		}
	}
	for _, p := range []string{"", "/series", "/sparks", "/metrics?range=1h&series=1", "/alerts"} {
		if w := e.do(t, "GET", "/api/instances/x/devices/d1"+p, nil, nil); w.Code != 404 {
			t.Errorf("unknown customer %s: %d", p, w.Code)
		}
	}
}
