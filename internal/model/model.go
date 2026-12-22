// Package model holds the shared types of the Zentrale: the summary every PK95 Monitoring
// container sends (or serves at /api/v1/summary) and the Zentrale's own objects.
//
// Summary, DeviceSummary and Alert mirror pk95monitoring/internal/model exactly (same JSON
// keys); they are the contract between the containers and the Zentrale.
package model

// ---- contract with the PK95 Monitoring containers ----

// Summary is pushed by a container (POST /api/v1/push) or fetched from its
// GET /api/v1/summary.
type Summary struct {
	Instance string          `json:"instance"` // name of the installation (customer)
	Version  string          `json:"version"`
	URL      string          `json:"url"`
	Time     int64           `json:"time"`
	State    string          `json:"state"`  // worst device state: ok, warn, crit, unknown
	Counts   map[string]int  `json:"counts"` // ok, warn, crit, unknown, maintenance, disabled
	Devices  []DeviceSummary `json:"devices"`
	Alerts   []Alert         `json:"alerts"` // active alerts
	// Central is what the container does with the thresholds of the Zentrale (only in a push,
	// nil from versions that do not know them).
	Central *CentralReport `json:"central,omitempty"`
	// Details are all checks with their latest values: in a push after the Zentrale asked for them
	// in its answer, and from GET /api/v1/summary?details=1. Older containers send none.
	Details []DeviceDetail `json:"details,omitempty"`
}

// DeviceDetail is one device with its checks. Agents attached to a device have their own entry
// with Parent set.
type DeviceDetail struct {
	ID     string        `json:"id"`
	Parent string        `json:"parent,omitempty"` // device the agent is attached to
	Node   string        `json:"node,omitempty"`   // part of the parent it belongs to, e.g. the Proxmox node
	Name   string        `json:"name"`
	Type   string        `json:"type"`
	State  string        `json:"state,omitempty"`
	Checks []CheckDetail `json:"checks"`
	// Hidden are checks switched off by a rule, Vanished those the device no longer reports.
	Hidden   []HiddenCheck   `json:"hidden,omitempty"`
	Vanished []VanishedCheck `json:"vanished,omitempty"`
	// Limits are the thresholds in effect for the values of the checks.
	Limits []Limit `json:"limits,omitempty"`
	// Ports are the switch ports whose link must be up.
	Ports    []string `json:"ports,omitempty"`
	System   string   `json:"system,omitempty"` // operating system of an agent
	Agent    string   `json:"agent,omitempty"`  // version of the agent
	Notes    string   `json:"notes,omitempty"`  // notes of the user
	LastPoll int64    `json:"last_poll,omitempty"`
	LastOK   int64    `json:"last_ok,omitempty"`
	Error    string   `json:"error,omitempty"` // why the device cannot be reached
}

// Limit is a threshold in effect with where it comes from.
type Limit struct {
	Threshold
	// Source is LimitDevice, LimitGlobal, LimitCentral, LimitDefault or the name of a profile
	// after LimitProfile.
	Source string `json:"source"`
}

// Sources of a Limit.
const (
	LimitDevice  = "device"
	LimitProfile = "profile:"
	LimitGlobal  = "global"
	LimitCentral = "central"
	LimitDefault = "default"
)

// EventEntry is one event of the Windows event log.
type EventEntry struct {
	Time    int64  `json:"t"`              // unix seconds
	Log     string `json:"log"`            // Windows event log; Linux "kernel" or "journal"
	Source  string `json:"src"`            // provider (Windows) or syslog identifier (Linux)
	Unit    string `json:"unit,omitempty"` // Linux: systemd unit
	ID      int    `json:"id"`
	Level   int    `json:"lvl"`
	Message string `json:"msg,omitempty"`
}

// HiddenCheck is a check switched off by a rule (listed so the UI can show it again).
type HiddenCheck struct {
	Key   string `json:"key"`
	Name  string `json:"name"`
	Group string `json:"group,omitempty"`
}

// VanishedCheck is a check of the inventory missing from the last collections.
type VanishedCheck struct {
	Key   string `json:"key"`
	Name  string `json:"name"`
	Group string `json:"group,omitempty"`
	Last  int64  `json:"last"` // last seen
}

// CheckDetail is one check of a DeviceDetail.
type CheckDetail struct {
	Key     string            `json:"key"`
	Name    string            `json:"name"`
	Group   string            `json:"group,omitempty"`
	State   string            `json:"state"`
	Message string            `json:"msg,omitempty"`
	Reason  string            `json:"reason,omitempty"` // why State is what it is
	Mode    string            `json:"mode,omitempty"`   // "quiet" (never alerts) or "new" (not decided yet)
	Muted   string            `json:"muted,omitempty"`  // state a quiet check would have
	Pending int               `json:"pending,omitempty"`
	Absent  bool              `json:"absent,omitempty"` // removable medium that is not attached
	Since   int64             `json:"since,omitempty"`  // last change of State
	Acked   bool              `json:"acked,omitempty"`
	Facts   map[string]string `json:"facts,omitempty"`
	Values  []Value           `json:"values,omitempty"`
	Events  []EventEntry      `json:"events,omitempty"` // latest events of a rule for system logs
}

// Value is the latest value of a metric.
type Value struct {
	Name     string  `json:"n"`
	Instance string  `json:"i,omitempty"`
	Series   string  `json:"s,omitempty"` // instance of its time series if that is not Instance (checks of websites)
	Unit     string  `json:"u,omitempty"`
	Value    float64 `json:"v"`
	Time     int64   `json:"t"` // when it was measured, 0 = has no history (forecasts)
}

// CentralReport tells the Zentrale which of its thresholds a container uses.
type CentralReport struct {
	Accept bool     `json:"accept"` // the container is set to take them over
	Rev    string   `json:"rev"`    // CentralThresholds.Rev it uses, "" = none yet
	Local  []string `json:"local"`  // metrics of them that the container's own thresholds override
	// Details: the container is set to send Summary.Details when asked.
	Details bool `json:"details"`
}

// CentralThresholds is the part of the answer to a push that sets the thresholds of the
// Zentrale in a container. An empty list takes them back.
type CentralThresholds struct {
	Rev  string      `json:"rev"`
	List []Threshold `json:"list"`
}

// DeviceSummary is one device of a container.
type DeviceSummary struct {
	ID          string         `json:"id"`
	Name        string         `json:"name"`
	Type        string         `json:"type"`
	Group       string         `json:"group"`
	Host        string         `json:"host"`
	Enabled     bool           `json:"enabled"`
	Maintenance bool           `json:"maintenance"`
	State       string         `json:"state"`
	Message     string         `json:"message"`
	LastSeen    int64          `json:"last_seen"`
	Checks      map[string]int `json:"checks"` // count per state
	// Latest load in percent, nil when unknown or from older containers; Disk is the fullest one.
	CPU  *float64 `json:"cpu,omitempty"`
	Mem  *float64 `json:"mem,omitempty"`
	Disk *float64 `json:"disk,omitempty"`
}

// Alert is an alert of a container (active while Ended is 0).
type Alert struct {
	ID         int64  `json:"id"`
	DeviceID   string `json:"device_id"`
	DeviceName string `json:"device_name"`
	CheckKey   string `json:"check_key"`
	CheckName  string `json:"check_name"`
	Severity   string `json:"severity"` // warn or crit
	Message    string `json:"message"`
	Started    int64  `json:"started"`
	Ended      int64  `json:"ended,omitempty"`
	AckedBy    string `json:"acked_by,omitempty"`
	AckedAt    int64  `json:"acked_at,omitempty"`
	// Held: the container still waits with the notification and drops the alert when it ends before.
	Held bool `json:"held,omitempty"`
}

// ---- Zentrale ----

// Instance modes.
const (
	ModePush = "push" // the container posts its summary to the Zentrale
	ModePull = "pull" // the Zentrale fetches /api/v1/summary from the container
)

// Instance states. Besides the container's own state (ok, warn, crit, unknown) an instance
// is "offline" when no summary arrived in time (push) or the container cannot be reached
// (pull), "new" before the first summary, "disabled" when switched off and "maintenance"
// during a maintenance window.
const (
	StateOK          = "ok"
	StateInfo        = "info" // fine, but worth knowing (an update is available): only checks, never an alert
	StateWarn        = "warn"
	StateCrit        = "crit"
	StateUnknown     = "unknown"
	StateOffline     = "offline"
	StateNew         = "new"
	StateDisabled    = "disabled"
	StateMaintenance = "maintenance"
)

// Instance is one PK95 Monitoring container known to the Zentrale.
type Instance struct {
	ID       string `json:"id"`
	Name     string `json:"name"`  // display name (default: the container's instance name)
	Group    string `json:"group"` // folder, "/" separates levels
	Notes    string `json:"notes"`
	Mode     string `json:"mode"`     // push or pull
	Interval int    `json:"interval"` // minutes between two summaries (push: as set in the container)
	Enabled  bool   `json:"enabled"`
	// NoAlerts: the Zentrale does not notify about this instance (offline, alerts).
	NoAlerts         bool  `json:"no_alerts"`
	MaintenanceUntil int64 `json:"maintenance_until"`

	// Push: SHA-256 of the push token (the plain token is shown once).
	TokenHash   string `json:"token_hash,omitempty"`
	TokenPrefix string `json:"token_prefix,omitempty"`

	// Pull: base URL of the container and its API token (pk95_…).
	URL         string `json:"url"`
	APIToken    string `json:"api_token,omitempty"`
	Fingerprint string `json:"fingerprint"` // SHA-256 of the container's certificate (AA:BB:…), "" = system CAs
	Insecure    bool   `json:"insecure"`    // accept any certificate (not recommended)

	Created int64 `json:"created"`

	// Number is given once and never changes; anonymous dashboards show "Kunde <Number>", or
	// Alias when set, instead of the name.
	Number int    `json:"number"`
	Alias  string `json:"alias"`

	// Thresholds of this customer, instead of the ones for all customers with the same metric.
	Thresholds []Threshold `json:"thresholds"`
	// NoThresholds: the container gets no thresholds from the Zentrale.
	NoThresholds bool `json:"no_thresholds"`
}

// InstanceStatus is the runtime state of an instance, persisted with the last summary.
type InstanceStatus struct {
	ID        string   `json:"id"`
	State     string   `json:"state"`     // see the State constants
	Since     int64    `json:"since"`     // state unchanged since
	LastSeen  int64    `json:"last_seen"` // last summary received
	LastTry   int64    `json:"last_try"`  // last pull attempt
	Error     string   `json:"error"`     // last pull problem ("" = fine)
	RemoteIP  string   `json:"remote_ip"` // sender of the last push
	Summaries int64    `json:"summaries"` // number of summaries received
	Summary   *Summary `json:"summary"`   // last summary (nil before the first one)

	// Unreported: went offline in a maintenance window, to be reported when the window is over.
	Unreported bool `json:"unreported,omitempty"`
}
