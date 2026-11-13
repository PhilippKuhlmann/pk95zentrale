// PK95 Monitoring Zentrale: one place for all PK95 Monitoring containers (customers).
package main

import (
	"context"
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
	cfg := app.Config{
		Version:   version,
		Listen:    env("PK95ZEN_LISTEN", ":8443"),
		DataDir:   env("PK95ZEN_DATA_DIR", "/data"),
		PublicURL: strings.TrimSpace(os.Getenv("PK95ZEN_PUBLIC_URL")),
		Name:      strings.TrimSpace(os.Getenv("PK95ZEN_NAME")),
		Demo:      flag("PK95ZEN_DEMO"),
		NoTLS:     flag("PK95ZEN_NO_TLS"),
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := app.Run(ctx, cfg); err != nil {
		log.Fatal(err)
	}
}

func env(key, def string) string {
	if v, ok := os.LookupEnv(key); ok {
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
