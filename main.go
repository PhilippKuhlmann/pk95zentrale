// PK95 Monitoring Zentrale: one place for all PK95 Monitoring containers (customers).
package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"os/signal"
	"strings"
	"syscall"

	"pk95zentrale/internal/app"
)

// version is set by the release build (-ldflags "-X main.version=…").
var version = "dev"

func main() {
	publicDemo, listen := flag("PK95_DEMO"), ":8443"
	if publicDemo {
		listen = ":8080" // plain HTTP behind the proxy of the demo server
	}
	cfg := app.Config{
		Version:   version,
		Listen:    env("PK95ZEN_LISTEN", listen),
		DataDir:   env("PK95ZEN_DATA_DIR", "/data"),
		PublicURL: strings.TrimSpace(os.Getenv("PK95ZEN_PUBLIC_URL")),
		Name:      strings.TrimSpace(os.Getenv("PK95ZEN_NAME")),
		Demo:      flag("PK95ZEN_DEMO"),
		NoTLS:     flag("PK95ZEN_NO_TLS"),

		PublicDemo:        publicDemo,
		DemoMonitoringURL: strings.TrimSpace(os.Getenv("PK95_DEMO_MONITORING_URL")),
		TrustedProxies:    os.Getenv("PK95_TRUSTED_PROXIES"),
	}
	if len(os.Args) > 1 {
		if os.Args[1] != app.ResetCommand {
			log.Fatalf("unknown command %q (known: %s)", os.Args[1], app.ResetCommand)
		}
		if err := app.ResetPassword(cfg.DataDir, os.Args[2:], os.Stdout); err != nil {
			fmt.Fprintln(os.Stderr, "Fehler:", err)
			os.Exit(1)
		}
		return
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := app.Run(ctx, cfg); err != nil {
		log.Fatal(err)
	}
}

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func flag(key string) bool {
	switch strings.ToLower(strings.TrimSpace(os.Getenv(key))) {
	case "1", "true", "yes", "on":
		return true
	}
	return false
}
