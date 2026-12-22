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
  `details.go`: checks and values of the devices (`Summary.Details`, sent because the answer to a push says `details: true`);
  `anon.go`: anonymous names; `thresholds.go`: central thresholds, handed over in the answer to a push; `demo.go`,
  `serverbackup.go`, `heartbeat.go`, `sessions.go`), `internal/backup` (backup files of the Zentrale, encryption, restore),
  `internal/metrics` (own database `metrics.db`, not in backups: latest checks and history of the values of all devices),
  `internal/api` (`api.go`: server, auth, push endpoint, static; `handlers.go`: UI API; `users.go`: accounts and roles;
  `totp.go`, `passkeys.go`, `serverbackup.go`), `internal/app` (restarts in the process after a restore; `reset-password`).
- Copied from PK95 Monitoring, keep in sync: `internal/notify`, `internal/app/cert.go`,
  `internal/api/password.go`, `internal/backup`, and in `internal/{api,core,store}` the files for
  users, totp, passkeys, sessions, quota, serverbackup and heartbeat (with their tests), `web/style.css` (Zentrale additions at the end), the first part of `web/app.js`
  (icons, helpers, API, toasts, dialogs, forms – up to the "PK95 Monitoring Zentrale" banner).
- `web/device.js` has the pages of a device and of a check, built like those of PK95 Monitoring; `web/checks.js` (service list,
  cards, explanations) and `web/charts.js` are copied from its `web/app.js` without everything that changes something: keep in sync.
- The containers cannot be reached from outside: everything to look at must come with the push, never by a link or call to them.
- The UI calls an instance "Kunde". Dashboards, TV screens and thresholds are in `web/boards.js`.
- Anonymous dashboards are made anonymous on the server (`core/anon.go`), never in the browser: new tile data must go
  through it.
- Run tests: `go test -race ./...`; all static checks: `make check`.
- Demo UI: `.claude/launch.json` → `demo` (port 18097, simulated customers); login in `data/demo/test-login`.
- Code is English (identifiers, comments, routes, JSON keys, logs); only user-facing texts are German.
- Mutating UI requests need the header `X-PK95: 1` (CSRF guard); `web/app.js` sets it in `api()`.
- Instance states: ok, warn, crit, unknown (from the container), offline (silent for 3 intervals, ≥ 5 min., or
  pull failed), new, plus effective maintenance/disabled (`core.EffectiveState`). History stores transitions only.
- Every new route of the UI needs an administrator unless `routeRole` (`internal/api/users.go`) says otherwise. The UI only
  hides what the server refuses: `data-op` (operator and up) and `data-adm` (administrator) on buttons, `role` in `NAV`.
- Schema changes: add a migration in `internal/store/store.go`; the old database is kept as `pk95zentrale.db.bak`.
