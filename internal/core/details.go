package core

import (
	"context"
	"errors"
	"log"
	"maps"
	"net/url"
	"slices"
	"strings"

	"pk95zentrale/internal/metrics"
	"pk95zentrale/internal/model"
	"pk95zentrale/internal/store"
)

// Checks and values of the devices. The Zentrale is often the only part that can be reached from
// outside, so the containers send everything needed to look at a device here (Summary.Details).

// WantsDetails reports whether the containers shall send all checks with their values.
func (c *Core) WantsDetails() bool { return c.Opt.Metrics != nil }

// Bounds of one text and of the entries of one device in the details of a summary.
const (
	maxDetailText   = 2000
	maxDetailID     = 200  // IDs of devices
	maxDetailDevs   = 5000 // a container sends 15 MiB at most, so more would be next to empty
	maxDetailChecks = 20000
	maxDetailEvents = 20
)

// takeDetails stores the details of a summary. Problems are only logged: the state of the
// customer counts more.
func (c *Core) takeDetails(id string, devs []model.DeviceDetail, now int64) {
	if c.Opt.Metrics == nil || devs == nil {
		return
	}
	cut := func(s string) string {
		if len(s) > maxDetailText {
			return strings.ToValidUTF8(s[:maxDetailText], "") + "…"
		}
		return s
	}
	list := make([]model.DeviceDetail, 0, len(devs))
	for _, d := range devs {
		if d.ID == "" || len(d.ID) > maxDetailID || len(d.Parent) > maxDetailID {
			continue
		}
		if len(list) == maxDetailDevs {
			log.Printf("details of %s: %d devices, only the first %d are kept", id, len(devs), maxDetailDevs)
			break
		}
		d.Checks = d.Checks[:min(len(d.Checks), maxDetailChecks)]
		d.Notes, d.Error = cut(d.Notes), cut(d.Error)
		for i := range d.Checks {
			k := &d.Checks[i]
			k.Name, k.Message, k.Reason = cut(k.Name), cut(k.Message), cut(k.Reason)
			k.Events = k.Events[:min(len(k.Events), maxDetailEvents)]
			for j := range k.Events {
				k.Events[j].Message = cut(k.Events[j].Message)
			}
		}
		list = append(list, d)
	}
	c.setReportedLimits(id, limitsOfLoad(list))
	if err := c.Opt.Metrics.Write(id, now, list); err != nil {
		log.Printf("details of %s: %v", id, err)
	}
}

// DeviceView is one device with everything the Zentrale knows about it.
type DeviceView struct {
	Instance Row                 `json:"instance"`
	Device   model.DeviceSummary `json:"device"`
	// Parts are the device itself and the agents attached to it.
	Parts []model.DeviceDetail `json:"parts"`
	Time  int64                `json:"time"` // when Parts arrived
	// Note says why there are no checks: "wait" (they come with the next summaries), "old" (the
	// container does not send them) or "" (there are some).
	Note string `json:"note"`
}

// DeviceView returns one device of a customer, or store.ErrNotFound. For an attached agent it is
// the device the agent belongs to.
func (c *Core) DeviceView(ctx context.Context, instanceID, deviceID string) (DeviceView, error) {
	v := DeviceView{Parts: []model.DeviceDetail{}}
	row, err := c.Row(instanceID)
	if err != nil {
		return v, err
	}
	v.Instance = row
	if m := c.Opt.Metrics; m != nil {
		if v.Parts, v.Time, err = m.Device(instanceID, deviceID); err != nil {
			return v, err
		}
		if len(v.Parts) == 1 && v.Parts[0].Parent != "" {
			deviceID = v.Parts[0].Parent
			if v.Parts, v.Time, err = m.Device(instanceID, deviceID); err != nil {
				return v, err
			}
		}
	}
	c.mu.Lock()
	in, ok := c.inst[instanceID]
	found, sends := false, false
	if st := c.st[instanceID]; ok && st != nil && st.Summary != nil {
		for _, d := range st.Summary.Devices {
			if d.ID == deviceID {
				v.Device, found = d, true
			}
		}
		sends = st.Summary.Central != nil && st.Summary.Central.Details
	}
	c.mu.Unlock()
	if !found {
		return v, store.ErrNotFound
	}
	if len(v.Parts) > 0 {
		return v, nil
	}
	if in.Mode == model.ModePull { // an older container: ask for the checks of this device
		d, err := c.remoteDevice(ctx, in, deviceID)
		if err != nil {
			return v, err
		}
		v.Parts, v.Time = []model.DeviceDetail{d}, c.Now().Unix()
		return v, nil
	}
	v.Note = "old"
	if sends {
		v.Note = "wait"
	}
	return v, nil
}

// remoteDevice fetches GET /api/v1/devices/{id} of a pull instance.
func (c *Core) remoteDevice(ctx context.Context, in model.Instance, deviceID string) (model.DeviceDetail, error) {
	var raw struct {
		Device model.DeviceSummary `json:"device"`
		Checks []struct {
			model.CheckDetail
			Reason  string        `json:"reason"`
			Metrics []model.Value `json:"metrics"`
		} `json:"checks"`
	}
	if err := c.get(ctx, in, "/api/v1/devices/"+url.PathEscape(deviceID), &raw, nil); err != nil {
		return model.DeviceDetail{}, err
	}
	d := model.DeviceDetail{ID: deviceID, Name: raw.Device.Name, Type: raw.Device.Type, Checks: []model.CheckDetail{}}
	for _, x := range raw.Checks {
		k := x.CheckDetail
		k.Reason, k.Values = x.Reason, x.Metrics
		d.Checks = append(d.Checks, k)
	}
	return d, nil
}

var errNoMetrics = errors.New("Messwerte werden nicht gespeichert.")

// History returns the course of series of a customer.
func (c *Core) History(instanceID string, series []int64, from, to int64) ([]metrics.History, error) {
	if _, err := c.Instance(instanceID); err != nil {
		return nil, err
	}
	if c.Opt.Metrics == nil {
		return nil, errNoMetrics
	}
	return c.Opt.Metrics.Query(instanceID, series, from, to, c.Now().Unix())
}

// DeviceSeries lists the time series of a device or attached agent.
func (c *Core) DeviceSeries(instanceID, deviceID string) ([]metrics.Series, error) {
	if _, err := c.Instance(instanceID); err != nil {
		return nil, err
	}
	if c.Opt.Metrics == nil {
		return []metrics.Series{}, nil
	}
	return c.Opt.Metrics.SeriesList(instanceID, c.Now().Unix(), deviceID)
}

// Spark is the course of a series as evenly spaced values, oldest first; nil = no value.
type Spark struct {
	metrics.Series
	Values []*float64 `json:"values"`
}

const (
	sparkSpan    = 6 * 3600
	maxSparks    = 600
	minSparkStep = 600
)

// Sparks returns the last hours of all series of a device for the small charts of its checks.
func (c *Core) Sparks(instanceID, deviceID string) ([]Spark, error) {
	in, err := c.Instance(instanceID)
	if err != nil {
		return nil, err
	}
	out := []Spark{}
	list, err := c.DeviceSeries(instanceID, deviceID)
	if err != nil || len(list) == 0 {
		return out, err
	}
	list = list[:min(len(list), maxSparks)]
	ids := make([]int64, len(list))
	for i, s := range list {
		ids[i] = s.ID
	}
	// wider than the distance of the values, or there would be gaps between them
	step := max(minSparkStep, int64(in.Interval)*90)
	n := max(sparkSpan/step, 2)
	to := c.Now().Unix()
	from := to - n*step
	hist, err := c.Opt.Metrics.Query(instanceID, ids, from, to, to)
	if err != nil {
		return nil, err
	}
	for _, h := range hist {
		sp, cnt := Spark{Series: h.Series, Values: make([]*float64, n)}, make([]float64, n)
		for _, p := range h.Points {
			i := min(max(p.TS-from, 0)/step, n-1)
			if sp.Values[i] == nil {
				sp.Values[i] = new(float64)
			}
			cnt[i]++
			*sp.Values[i] += (p.Avg - *sp.Values[i]) / cnt[i]
		}
		out = append(out, sp)
	}
	return out, nil
}

// pruneMetrics removes old values and those of deleted customers.
func (c *Core) pruneMetrics() {
	if c.Opt.Metrics == nil {
		return
	}
	c.mu.Lock()
	keep := make([]string, 0, len(c.inst))
	for id := range c.inst {
		keep = append(keep, id)
	}
	c.mu.Unlock()
	c.limMu.Lock()
	maps.DeleteFunc(c.limits, func(id string, _ deviceLimits) bool { return !slices.Contains(keep, id) })
	c.limMu.Unlock()
	if err := c.Opt.Metrics.Prune(c.Now().Unix(), keep); err != nil {
		log.Printf("prune metrics: %v", err)
	}
}
