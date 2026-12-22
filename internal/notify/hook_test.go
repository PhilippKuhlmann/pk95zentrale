package notify

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// The error is logged and shown: it names the server, but never the address with its secrets.
func TestHookErrorWithoutToken(t *testing.T) {
	for _, kind := range []string{"ntfy", "gotify", "json"} {
		for _, u := range []string{"http://127.0.0.1:1/message", "http://127.0.0.1:1/message?token=t0k", "http://u:t0k@127.0.0.1:1/t0k", "http://127.0.0.1:1/t0k%zz"} {
			err := Send(context.Background(), Settings{HookEnabled: true, HookKind: kind, HookURL: u, HookToken: "t0k"}, Message{Title: "x"})
			if err == nil || strings.Contains(err.Error(), "t0k") {
				t.Errorf("%s %s: %v", kind, u, err)
			}
			if !strings.HasSuffix(u, "%zz") && !strings.Contains(err.Error(), "127.0.0.1:1 nicht erreichbar") {
				t.Errorf("%s %s: server missing: %v", kind, u, err)
			}
		}
	}
}

// The Gotify token travels in a header, never in the URL.
func TestGotifyTokenInHeader(t *testing.T) {
	var gotKey, gotQuery string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotKey, gotQuery = r.Header.Get("X-Gotify-Key"), r.URL.RawQuery
	}))
	t.Cleanup(srv.Close)
	s := Settings{HookEnabled: true, HookKind: "gotify", HookURL: srv.URL + "/message", HookToken: "a&b=c"}
	if err := Send(context.Background(), s, Message{Severity: "warning", Title: "x"}); err != nil {
		t.Fatal(err)
	}
	if gotKey != "a&b=c" || gotQuery != "" {
		t.Errorf("key %q query %q", gotKey, gotQuery)
	}
}
