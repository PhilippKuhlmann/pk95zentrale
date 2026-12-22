package api

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"net/http"
	"net/http/httptest"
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

	var v core.DeviceView
	w := e.do(t, "GET", "/api/instances/"+in.ID+"/devices/d1", nil, nil)
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil || len(v.Series) != 1 || len(v.Parts) != 1 {
		t.Fatalf("device: %d %s", w.Code, w.Body)
	}
	if w := e.do(t, "GET", "/api/instances/"+in.ID+"/values?span=3600&series=1", nil, nil); w.Code != 200 || !strings.Contains(w.Body.String(), ",42,42,42]") {
		t.Fatalf("values: %d %s", w.Code, w.Body)
	}
	for q, want := range map[string]int{"span=3600&series=x": 400, "span=1&series=1": 400, "span=99999999999&series=1": 400, "series=1": 400,
		"span=3600&series=1" + strings.Repeat(",1", 16): 400} {
		if w := e.do(t, "GET", "/api/instances/"+in.ID+"/values?"+q, nil, nil); w.Code != want {
			t.Errorf("%s: %d", q, w.Code)
		}
	}
	if w := e.do(t, "GET", "/api/instances/x/values?span=3600&series=1", nil, nil); w.Code != 404 {
		t.Errorf("unknown customer: %d", w.Code)
	}
}
