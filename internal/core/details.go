package core

import (
	"context"
	"errors"
	"log"
	"net/url"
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
	maxDetailChecks = 20000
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
		if d.ID == "" {
			continue
		}
		d.Checks = d.Checks[:min(len(d.Checks), maxDetailChecks)]
		for i := range d.Checks {
			k := &d.Checks[i]
			k.Name, k.Message = cut(k.Name), cut(k.Message)
		}
		list = append(list, d)
	}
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
	Note   string           `json:"note"`
	Series []metrics.Series `json:"series"`
}

// DeviceView returns one device of a customer, or store.ErrNotFound.
func (c *Core) DeviceView(ctx context.Context, instanceID, deviceID string) (DeviceView, error) {
	v := DeviceView{Parts: []model.DeviceDetail{}, Series: []metrics.Series{}}
	row, err := c.Row(instanceID)
	if err != nil {
		return v, err
	}
	v.Instance = row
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
	if m := c.Opt.Metrics; m != nil {
		if v.Parts, v.Time, err = m.Device(instanceID, deviceID); err != nil {
			return v, err
		}
		ids := []string{deviceID}
		for _, p := range v.Parts {
			if p.ID != deviceID {
				ids = append(ids, p.ID)
			}
		}
		if v.Series, err = m.SeriesList(instanceID, c.Now().Unix(), ids...); err != nil {
			return v, err
		}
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
		if x.Reason != "" {
			k.Message = x.Reason
		}
		k.Values = x.Metrics
		d.Checks = append(d.Checks, k)
	}
	return d, nil
}

// History returns the course of series of a customer.
func (c *Core) History(instanceID string, series []int64, from, to int64) ([]metrics.History, error) {
	if _, err := c.Instance(instanceID); err != nil {
		return nil, err
	}
	if c.Opt.Metrics == nil {
		return nil, errors.New("Messwerte werden nicht gespeichert.")
	}
	return c.Opt.Metrics.Query(instanceID, series, from, to, c.Now().Unix())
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
	if err := c.Opt.Metrics.Prune(c.Now().Unix(), keep); err != nil {
		log.Printf("prune metrics: %v", err)
	}
}
