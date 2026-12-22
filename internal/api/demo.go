package api

import (
	"net/http"

	"pk95zentrale/internal/store"
)

// Public demo (PK95_DEMO=1): all visitors share one account and may look at everything, but
// change nothing. The credentials are public on purpose, the login page shows them.
const (
	DemoUser     = "demo"
	DemoPassword = "pk95-demo-2026"
	demoLocked   = "In der Demo nicht möglich."
)

// demoAllows is the write lock of the public demo. It sits in front of all routes and locks
// by default: only reading requests pass, and the writing ones listed here. A new write
// route is therefore locked until somebody adds it.
func demoAllows(r *http.Request) bool {
	switch r.Method {
	case http.MethodGet, http.MethodHead:
		return true
	case http.MethodPost:
		return r.URL.Path == "/api/login" || r.URL.Path == "/api/logout"
	}
	return false
}

// CreateDemoUser adds the shared account of the public demo.
func CreateDemoUser(st *store.Store) error {
	hash, err := hashWith(DemoPassword, 1000) // public anyway, and signing in stays cheap
	if err != nil {
		return err
	}
	_, err = st.CreateUser(DemoUser, hash)
	return err
}

// demoInfo is the part of GET /api/session that only exists in the public demo: the login
// shown on the login page and where links into a customer's monitoring lead ("" = no links).
func (s *Server) demoInfo() map[string]string {
	return map[string]string{"user": DemoUser, "password": DemoPassword, "monitoring_url": s.Opt.DemoMonitoringURL}
}
