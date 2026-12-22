# PK95 Monitoring Zentrale

Central instance for all PK95 Monitoring containers (`~/code/pk95monitoring`, one per customer). Containers
push their summary (`POST /api/v1/push`, bearer push token `pk95z_…`) or the Zentrale pulls
`GET /api/v1/summary` (API token `pk95_…`, certificate pinned by SHA-256). Single Go binary, SQLite,
embedded vanilla-JS SPA in the PK95 Core design. Overview of features and env: `README.md`.

- Contract with the containers: `internal/model` (`Summary`, `DeviceSummary`, `Alert`) mirrors
  `pk95monitoring/internal/model` exactly – change both together.
- Packages: `internal/store` (SQLite: settings, instances as objects, statuses with last summary, history =
  state transitions, alerts mirror, events, users/sessions), `internal/core` (`core.go`: settings, instances,
  state, events/notifications; `ingest.go`: push/pull ingest, TLS pinning, views, timeline; `boards.go`: dashboards;
  `anon.go`: anonymous names; `thresholds.go`: central thresholds, handed over in the answer to a push; `demo.go`),
  `internal/api` (`api.go`: server, auth, push endpoint, static; `handlers.go`: UI API), `internal/app`.
- Copied from PK95 Monitoring, keep in sync: `internal/notify`, `internal/app/cert.go`,
  `internal/api/password.go`, `web/style.css` (Zentrale additions at the end), the first part of `web/app.js`
  (icons, helpers, API, toasts, dialogs, forms – up to the "PK95 Monitoring Zentrale" banner).
- The UI calls an instance "Kunde". Dashboards, TV screens and thresholds are in `web/boards.js`.
- Anonymous dashboards are made anonymous on the server (`core/anon.go`), never in the browser: new tile data must go
  through it.
- Run tests: `go test -race ./...`; all static checks: `make check`.
- Demo UI: `.claude/launch.json` → `demo` (port 18097, simulated customers); login in `data/demo/test-login`.
- Code is English (identifiers, comments, routes, JSON keys, logs); only user-facing texts are German.
- Mutating UI requests need the header `X-PK95: 1` (CSRF guard); `web/app.js` sets it in `api()`.
- Instance states: ok, warn, crit, unknown (from the container), offline (silent for 3 intervals, ≥ 5 min., or
  pull failed), new, plus effective maintenance/disabled (`core.EffectiveState`). History stores transitions only.
