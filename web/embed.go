// Package web holds the web UI (vanilla JS single page app), embedded into the binary.
package web

import "embed"

// FS contains the web UI: ui is an unchanged copy of the PK95 Design package, everything else is
// ours. helpers.js, checks.js, charts.js and checks.css are shared with PK95 Monitoring.
//
//go:embed index.html helpers.js app.js pages.js settings.js boards.js checks.js charts.js device.js checks.css zentrale.css ui
var FS embed.FS
