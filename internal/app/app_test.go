package app

import (
	"context"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// The public demo starts without any setup, speaks HTTP behind the proxy, never touches the
// data directory and leaves nothing behind.
func TestPublicDemoRuns(t *testing.T) {
	tmp := t.TempDir()
	t.Setenv("TMPDIR", tmp)
	data := filepath.Join(t.TempDir(), "data")
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := l.Addr().String()
	l.Close()

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		done <- Run(ctx, Config{Version: "test", Listen: addr, DataDir: data, PublicDemo: true, TrustedProxies: "127.0.0.1"})
	}()
	defer cancel()
	var res *http.Response
	for range 600 {
		if res, err = http.Get("http://" + addr + "/api/session"); err == nil {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if err != nil {
		t.Fatal(err)
	}
	b, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if !strings.Contains(string(b), `"public_demo"`) {
		t.Fatalf("session: %s", b)
	}

	req, _ := http.NewRequest("POST", "http://"+addr+"/api/login", strings.NewReader(`{"username":"demo","password":"pk95-demo-2026"}`))
	req.Header.Set("X-PK95", "1")
	req.Header.Set("X-Forwarded-Proto", "https")
	req.Header.Set("X-Forwarded-For", "198.51.100.1")
	if res, err = http.DefaultClient.Do(req); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if c := res.Cookies(); res.StatusCode != 200 || len(c) != 1 || !c[0].Secure {
		t.Fatalf("login: %d %v", res.StatusCode, c)
	}

	if dirs, _ := os.ReadDir(tmp); len(dirs) != 1 {
		t.Errorf("temporary directory: %v", dirs)
	}
	cancel()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if dirs, _ := os.ReadDir(tmp); len(dirs) != 0 {
		t.Errorf("left behind: %v", dirs)
	}
	if _, err := os.Stat(data); !os.IsNotExist(err) {
		t.Errorf("data directory touched: %v", err)
	}
}

func TestPublicDemoRejectsBadConfig(t *testing.T) {
	for _, cfg := range []Config{{PublicDemo: true, DemoMonitoringURL: "javascript:alert(1)"}, {TrustedProxies: "proxy"}} {
		if err := Run(context.Background(), cfg); err == nil || !strings.Contains(err.Error(), "PK95_") {
			t.Errorf("%+v: %v", cfg, err)
		}
	}
}
