package model

// Copied from pk95monitoring/internal/model (Threshold, DefaultThresholds) – keep in sync. The
// Zentrale does not evaluate checks; it hands thresholds to the containers and needs the
// defaults to show what applies without a central value.

// Threshold turns a metric value into a state.
type Threshold struct {
	// Metric is a metric name ("disk.usage") or name:instance ("disk.usage:/var").
	Metric string   `json:"metric"`
	Warn   *float64 `json:"warn,omitempty"`
	Crit   *float64 `json:"crit,omitempty"`
	// Below: the state is bad when the value is lower (battery, certificate days, toner).
	Below bool `json:"below,omitempty"`
	// Count is the number of consecutive bad values before the state changes (default 1).
	Count    int  `json:"count,omitempty"`
	Disabled bool `json:"disabled,omitempty"`
}

func f(v float64) *float64 { return &v }

// DefaultThresholds are used unless the settings or a device override them.
func DefaultThresholds() []Threshold {
	return []Threshold{
		{Metric: "cpu.usage", Warn: f(90), Crit: f(98), Count: 5},
		{Metric: "mem.usage", Warn: f(90), Crit: f(97), Count: 3},
		{Metric: "disk.usage", Warn: f(85), Crit: f(95)},
		{Metric: "storage.usage", Warn: f(85), Crit: f(95)},
		{Metric: "guest.disk", Warn: f(85), Crit: f(95)},
		{Metric: "ping.loss", Warn: f(20), Crit: f(100), Count: 2},
		{Metric: "http.time", Warn: f(5000), Crit: f(15000), Count: 2},
		{Metric: "cert.days", Warn: f(21), Crit: f(7), Below: true},
		{Metric: "domain.days", Warn: f(30), Crit: f(14), Below: true},
		{Metric: "ups.battery", Warn: f(50), Crit: f(20), Below: true},
		{Metric: "ups.runtime", Warn: f(10), Crit: f(5), Below: true},
		{Metric: "printer.toner", Warn: f(10), Crit: f(2), Below: true},
		{Metric: "poe.usage", Warn: f(85), Crit: f(95)},
		{Metric: "updates.security", Warn: f(1)},
		{Metric: "updates.age", Warn: f(35), Crit: f(60)},
		{Metric: "updates.failed", Warn: f(1)},
		// a daily backup older than a day and a half (warn) or two days and more (crit)
		{Metric: "backup.age", Warn: f(30), Crit: f(54)},
		// a backup of less than half the usual size: data is missing, or was deleted
		{Metric: "backup.shrink", Warn: f(50)},
		// a Hyper-V checkpoint grows a differencing disk: a week is suspicious, a month harmful
		{Metric: "checkpoint.age", Warn: f(7), Crit: f(30)},
		{Metric: "snapshot.age", Warn: f(7), Crit: f(30)},
		// Docker: any automatic restart within the last hour is a crash; five are a restart loop
		{Metric: "docker.restarts", Warn: f(1), Crit: f(5)},
		// storage forecast: full within a month (warn) or a week (crit)
		{Metric: "forecast.days", Warn: f(30), Crit: f(7), Below: true},
		// Active Directory: inbound replication older than half a day / a day; Kerberos fails beyond 5 minutes of clock offset
		{Metric: "ad.repl_age", Warn: f(12), Crit: f(24)},
		{Metric: "ad.time_offset", Warn: f(60), Crit: f(240)},
		// Microsoft 365: Entra Connect syncs every 30 minutes; app secrets and certificates
		// expiring within a month (warn) or a week (crit); a trial or ending subscription
		{Metric: "m365.sync_age", Warn: f(3), Crit: f(12)},
		// SQL Server: log backups (usually every 15–60 minutes) older than a day; Express data
		// files close to the 10 GB limit
		{Metric: "mssql.log_backup_age", Warn: f(24), Crit: f(72)},
		{Metric: "mssql.express_usage", Warn: f(80), Crit: f(95)},
		// Microsoft Defender: signatures update several times a day; three days old means updates fail
		{Metric: "av.signature_age", Warn: f(3), Crit: f(7)},
		{Metric: "m365.cred_days", Warn: f(30), Crit: f(7), Below: true},
		{Metric: "m365.sub_days", Warn: f(14), Crit: f(3), Below: true},
		// firewall subscriptions (Sophos): a month to renew, crit in the last week
		{Metric: "license.days", Warn: f(30), Crit: f(7), Below: true},
		// connection tracking table of a firewall: full means new connections are dropped
		{Metric: "conntrack.usage", Warn: f(80), Crit: f(95)},
		// Proxmox hardware and storage health
		{Metric: "cpu.iowait", Warn: f(10), Crit: f(25), Count: 5},
		{Metric: "disk.temp", Warn: f(60), Crit: f(70), Count: 2},
		{Metric: "disk.wearout", Warn: f(90), Crit: f(98)},
		{Metric: "disk.spare", Warn: f(20), Crit: f(10), Below: true},
		{Metric: "disk.pending", Warn: f(1), Crit: f(10)},
		{Metric: "disk.reallocated", Warn: f(1)},
		{Metric: "disk.uncorrectable", Warn: f(1)},
		{Metric: "disk.media_errors", Warn: f(1)},
		{Metric: "zfs.usage", Warn: f(80), Crit: f(90)},
		{Metric: "zfs.errors", Warn: f(1)},
		{Metric: "zfs.scrub_age", Warn: f(35)},
	}
}
