package core

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"strings"
	"time"

	"pk95zentrale/internal/model"
	"pk95zentrale/internal/store"
)

// Central thresholds: a list for all customers (Settings.Thresholds) and one per customer
// (Instance.Thresholds), which replaces entries with the same metric. A container gets the
// result with the answer to its push and uses it below its own thresholds and above the
// built-in defaults. A pulled container cannot be reached with it: its API is read-only.

// States of PolicyStatus.
const (
	PolicyNone    = "none"    // nothing to hand over
	PolicyPull    = "pull"    // the container is pulled, so it never gets them
	PolicyWaiting = "waiting" // no summary yet
	PolicyOld     = "old"     // the version of the container does not know them
	PolicyRefused = "refused" // switched off in the container
	PolicyPending = "pending" // the container gets them with its next push
	PolicyActive  = "active"  // the container uses them
	PolicyOff     = "off"     // switched off for this customer in the Zentrale
)

// PolicyStatus is what became of the thresholds of an instance.
type PolicyStatus struct {
	State string   `json:"state"`
	Count int      `json:"count"` // entries that apply
	Own   int      `json:"own"`   // of them set for this customer
	Local []string `json:"local"` // metrics the container's own thresholds override
}

// effectiveThresholds are the thresholds for one instance; never nil.
func effectiveThresholds(global []model.Threshold, in model.Instance) []model.Threshold {
	out := []model.Threshold{}
	if in.NoThresholds {
		return out
	}
	own := map[string]bool{}
	for _, t := range in.Thresholds {
		own[t.Metric] = true
	}
	for _, t := range global {
		if !own[t.Metric] {
			out = append(out, t)
		}
	}
	return append(out, in.Thresholds...)
}

// thresholdRev identifies a list, so that a container is asked for nothing it already has.
func thresholdRev(list []model.Threshold) string {
	b, _ := json.Marshal(list)
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:6])
}

// PolicyFor is what the answer to a push hands to the container.
func (c *Core) PolicyFor(id string) (model.CentralThresholds, error) {
	in, err := c.Instance(id)
	if err != nil {
		return model.CentralThresholds{}, err
	}
	list := effectiveThresholds(c.Settings().Thresholds, in)
	return model.CentralThresholds{Rev: thresholdRev(list), List: list}, nil
}

// policyStatus compares what an instance should use with what it reported (c.mu held).
func (c *Core) policyStatus(in model.Instance, st *model.InstanceStatus) PolicyStatus {
	list := effectiveThresholds(c.Settings().Thresholds, in)
	p := PolicyStatus{Count: len(list), Own: len(in.Thresholds), Local: []string{}}
	var rep *model.CentralReport
	if st.Summary != nil {
		rep = st.Summary.Central
	}
	if rep != nil && rep.Local != nil {
		p.Local = rep.Local
	}
	inUse := rep != nil && rep.Rev != "" && rep.Rev != thresholdRev([]model.Threshold{})
	switch {
	case in.NoThresholds && !inUse:
		p.State = PolicyOff
	case len(list) == 0 && !inUse:
		p.State = PolicyNone
	case in.Mode == model.ModePull:
		p.State = PolicyPull
	case st.Summary == nil:
		p.State = PolicyWaiting
	case rep == nil:
		p.State = PolicyOld
	case !rep.Accept:
		p.State = PolicyRefused
	case rep.Rev == thresholdRev(list):
		p.State = PolicyActive
	default:
		p.State = PolicyPending
	}
	return p
}

// SaveInstanceThresholds stores the thresholds of one customer. Field errors are keyed
// "thresholds.N.field".
func (c *Core) SaveInstanceThresholds(id string, list []model.Threshold, off bool) (map[string]string, error) {
	errs := map[string]string{}
	if list == nil {
		list = []model.Threshold{}
	}
	validateThresholds(list, errs)
	if len(errs) > 0 {
		return errs, nil
	}
	c.mu.Lock()
	in, ok := c.inst[id]
	if !ok {
		c.mu.Unlock()
		return nil, store.ErrNotFound
	}
	in.Thresholds, in.NoThresholds = list, off
	if err := c.St.Put(kindInstance, id, in); err != nil {
		c.mu.Unlock()
		return nil, err
	}
	c.inst[id] = in
	c.mu.Unlock()
	body := fmt.Sprintf("%d eigene.", len(list))
	if off {
		body = "Dieser Kunde bekommt keine Schwellwerte der Zentrale."
	}
	c.event("info", "Schwellwerte", fmt.Sprintf("Schwellwerte für „%s“ geändert", c.nameOf(id)), body, id, false, "")
	return nil, nil
}

const maxThresholds = 200

var metricRe = regexp.MustCompile(`^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$`)

// validateThresholds checks a list like the containers do (pk95monitoring/internal/core/eval.go);
// errors are keyed "thresholds.N.field".
func validateThresholds(list []model.Threshold, errs map[string]string) {
	if len(list) > maxThresholds {
		errs["thresholds"] = fmt.Sprintf("Höchstens %d Schwellwerte.", maxThresholds)
		return
	}
	seen := map[string]int{}
	for i := range list {
		t := &list[i]
		key := func(f string) string { return fmt.Sprintf("thresholds.%d.%s", i, f) }
		name, inst, hasInst := strings.Cut(strings.TrimSpace(t.Metric), ":")
		name, inst = strings.TrimSpace(name), strings.TrimSpace(inst)
		switch {
		case name == "":
			errs[key("metric")] = "Messwert auswählen."
		case !metricRe.MatchString(name):
			errs[key("metric")] = "Ungültiger Messwert."
		case hasInst && inst == "", len(inst) > 256:
			errs[key("instance")] = "Instanz angeben oder leer lassen."
		}
		t.Metric = name
		if hasInst {
			t.Metric += ":" + inst
		}
		if j, dup := seen[t.Metric]; dup && t.Metric != "" {
			errs[key("metric")] = fmt.Sprintf("Doppelt (wie Zeile %d).", j+1)
		}
		seen[t.Metric] = i
		for f, v := range map[string]*float64{"warn": t.Warn, "crit": t.Crit} {
			if v != nil && (math.IsNaN(*v) || math.IsInf(*v, 0)) {
				errs[key(f)] = "Zahl angeben."
			}
		}
		if !t.Disabled && t.Warn == nil && t.Crit == nil {
			errs[key("warn")] = "Warnung oder Kritisch angeben."
		}
		if t.Warn != nil && t.Crit != nil {
			if !t.Below && *t.Crit < *t.Warn {
				errs[key("crit")] = "Kritisch muss mindestens so hoch sein wie Warnung."
			}
			if t.Below && *t.Crit > *t.Warn {
				errs[key("crit")] = "Unterhalb: Kritisch muss höchstens so hoch sein wie Warnung."
			}
		}
		if t.Count < 0 || t.Count > 100 {
			errs[key("count")] = "Anzahl zwischen 1 und 100."
		}
	}
}

// loadState judges a value by the threshold that applies to its metric at a customer.
func loadState(metric string, v float64, list []model.Threshold) string {
	for _, l := range [][]model.Threshold{list, model.DefaultThresholds()} {
		for _, t := range l {
			if t.Metric != metric {
				continue
			}
			hit := func(lim *float64) bool { return lim != nil && ((!t.Below && v >= *lim) || (t.Below && v <= *lim)) }
			switch {
			case t.Disabled:
				return ""
			case hit(t.Crit):
				return model.StateCrit
			case hit(t.Warn):
				return model.StateWarn
			}
			return model.StateOK
		}
	}
	return ""
}

// ---- availability ----

// availStat is a cached availability: every screen and list asks for the same ones.
type availStat struct {
	at    int64
	value float64
}

const availCache = 120 // seconds

// availability is the share of the last days an instance was reachable, -1 without data.
func (c *Core) availability(ctx context.Context, id string, span time.Duration) (float64, error) {
	now := c.Now()
	key := id + "|" + span.String()
	c.statMu.Lock()
	s, ok := c.stats[key]
	c.statMu.Unlock()
	if ok && now.Unix()-s.at < availCache && now.Unix() >= s.at {
		return s.value, nil
	}
	segs, err := c.Timeline(ctx, id, now.Add(-span).Unix())
	if err != nil {
		return -1, err
	}
	s = availStat{now.Unix(), Availability(segs)}
	c.statMu.Lock()
	c.stats[key] = s
	c.statMu.Unlock()
	return s.value, nil
}

// AddStats fills the availability and the number of alerts of the last 30 days.
func (c *Core) AddStats(ctx context.Context, rows []Row) error {
	const month = 30 * 24 * time.Hour
	n, err := c.St.AlertStats(ctx, c.Now().Add(-month))
	if err != nil {
		return err
	}
	for i := range rows {
		a, err := c.availability(ctx, rows[i].ID, month)
		if err != nil {
			return err
		}
		k := n[rows[i].ID]
		rows[i].Avail30, rows[i].Alerts30 = &a, &k
	}
	return nil
}
