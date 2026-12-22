// Package app wires store, core, API and web UI together and runs the HTTP(S) server.
package app

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"errors"
	"fmt"
	"log"
	"math/big"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"pk95zentrale/internal/api"
	"pk95zentrale/internal/backup"
	"pk95zentrale/internal/core"
	"pk95zentrale/internal/metrics"
	"pk95zentrale/internal/store"
	"pk95zentrale/web"
)

// Config is the runtime configuration (from the environment, see README).
type Config struct {
	Version   string
	Listen    string // HTTPS listener (HTTP with NoTLS)
	DataDir   string
	PublicURL string // address of the Zentrale ("" = setting, else from the request)
	Name      string // name of the Zentrale (wins over the setting)
	Demo      bool   // simulated customer containers
	NoTLS     bool   // plain HTTP behind a reverse proxy
	// PublicDemo (PK95_DEMO): read-only demo for visitors. Sample data in a temporary directory
	// (DataDir is never touched), plain HTTP, login demo, no connection to the outside.
	PublicDemo        bool
	DemoMonitoringURL string // where links into a customer's monitoring lead ("" = no links)
	TrustedProxies    string // PK95_TRUSTED_PROXIES: addresses and CIDR ranges
}

// Run starts everything and blocks until ctx is done. A restore of a backup replaces the
// database, so it starts everything anew.
func Run(ctx context.Context, cfg Config) error {
	for {
		again, err := run(ctx, cfg)
		if err != nil || !again || ctx.Err() != nil {
			return err
		}
		log.Printf("restarting with the restored backup")
	}
}

func run(ctx context.Context, cfg Config) (restart bool, err error) {
	proxies, err := api.ParseTrustedProxies(cfg.TrustedProxies)
	if err != nil {
		return false, fmt.Errorf("PK95_TRUSTED_PROXIES: %w", err)
	}
	if cfg.PublicDemo {
		if u, err := url.Parse(cfg.DemoMonitoringURL); err != nil || (cfg.DemoMonitoringURL != "" && ((u.Scheme != "https" && u.Scheme != "http") || u.Host == "")) {
			return false, fmt.Errorf("PK95_DEMO_MONITORING_URL: %q is not an http(s) address", cfg.DemoMonitoringURL)
		}
		dir, err := os.MkdirTemp("", "pk95zentrale-demo-")
		if err != nil {
			return false, fmt.Errorf("demo: %w", err)
		}
		defer os.RemoveAll(dir)
		cfg.DataDir, cfg.PublicURL, cfg.Name, cfg.Demo, cfg.NoTLS = dir, "", "", true, true
	}
	if err := os.MkdirAll(cfg.DataDir, 0o700); err != nil {
		return false, err
	}
	restored, err := backup.Apply(cfg.DataDir)
	if err != nil {
		return false, fmt.Errorf("restore: %w", err)
	}
	st, err := store.Open(filepath.Join(cfg.DataDir, backup.DBFile))
	if err != nil {
		return false, err
	}
	defer st.Close()
	values, err := metrics.Open(filepath.Join(cfg.DataDir, metrics.DBFile))
	if err != nil {
		return false, err
	}
	defer values.Close()
	c, err := core.New(st, core.Options{Metrics: values, Version: cfg.Version, DataDir: cfg.DataDir, PublicURL: cfg.PublicURL, Name: cfg.Name, Demo: cfg.Demo, PublicDemo: cfg.PublicDemo})
	if err != nil {
		return false, err
	}
	if cfg.PublicDemo {
		err = api.CreateDemoUser(st)
	} else {
		err = ensureSetupCode(st, cfg.DataDir)
	}
	if err != nil {
		return false, err
	}

	if restored != nil {
		c.Restored(*restored)
	}

	again := make(chan struct{}, 1)
	opt := api.Options{Secure: !cfg.NoTLS, TrustedProxies: proxies, DemoMonitoringURL: cfg.DemoMonitoringURL, Restart: func() {
		select {
		case again <- struct{}{}:
		default:
		}
	}}
	var tlsCfg *tls.Config
	if !cfg.NoTLS {
		cert, err := loadOrCreateCert(cfg.DataDir, publicHost(cfg.PublicURL))
		if err != nil {
			return false, fmt.Errorf("certificate: %w", err)
		}
		info := certInfo(cert)
		opt.Fingerprint, opt.PubKeyPin, opt.Trusted = info.fingerprint, info.pin, info.trusted
		tlsCfg = &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12}
		log.Printf("certificate SHA-256 fingerprint %s (trusted by system CAs: %v)", info.fingerprint, info.trusted)
	}

	runCtx, cancelRun := context.WithCancel(ctx)
	defer cancelRun()
	if cfg.Demo {
		if err := c.StartDemo(runCtx); err != nil {
			return false, fmt.Errorf("demo: %w", err)
		}
	}
	coreDone := make(chan struct{})
	go func() {
		defer close(coreDone)
		c.Run(runCtx)
	}()

	srv := &http.Server{
		Addr:              cfg.Listen,
		Handler:           api.New(c, web.FS, opt),
		TLSConfig:         tlsCfg,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       2 * time.Minute,
		WriteTimeout:      2 * time.Minute,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    64 << 10,
	}
	errc := make(chan error, 1)
	go func() {
		if cfg.NoTLS {
			errc <- srv.ListenAndServe()
		} else {
			errc <- srv.ListenAndServeTLS("", "")
		}
	}()
	scheme := "https"
	if cfg.NoTLS {
		scheme = "http"
	}
	log.Printf("PK95 Monitoring Zentrale %s listening on %s (%s, data: %s, demo: %v, public demo: %v)", cfg.Version, cfg.Listen, scheme, cfg.DataDir, cfg.Demo, cfg.PublicDemo)

	var runErr error
	select {
	case <-ctx.Done():
	case <-again:
		restart = true
	case err := <-errc:
		if !errors.Is(err, http.ErrServerClosed) {
			runErr = err
		}
	}
	sctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(sctx); err != nil && restart {
		srv.Close() // a download must not hold up the restart
	} else if err != nil && runErr == nil {
		runErr = err
	}
	cancelRun()
	select {
	case <-coreDone:
	case <-time.After(15 * time.Second):
		log.Printf("core did not stop within 15 s")
	}
	return restart, runErr
}

// ensureSetupCode writes a one-time code while no account exists and logs it.
func ensureSetupCode(st *store.Store, dataDir string) error {
	path := api.SetupCodePath(dataDir)
	n, err := st.UserCount()
	if err != nil {
		return err
	}
	if n > 0 {
		_ = os.Remove(path)
		return nil
	}
	code := ""
	if b, err := os.ReadFile(path); err == nil {
		code = strings.TrimSpace(string(b))
	}
	if code == "" {
		code = newSetupCode()
		if err := os.WriteFile(path, []byte(code+"\n"), 0o600); err != nil {
			return err
		}
	}
	log.Printf("setup code: %s (also in %s)", code, path)
	return nil
}

func newSetupCode() string {
	const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	buf := make([]byte, 8)
	for i := range buf {
		n, _ := rand.Int(rand.Reader, big.NewInt(int64(len(alphabet))))
		buf[i] = alphabet[n.Int64()]
	}
	return string(buf[:4]) + "-" + string(buf[4:])
}
