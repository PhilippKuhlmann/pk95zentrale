package core

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// The heartbeat tells an outside service (PK95 Uptime, Uptime Kuma, healthchecks.io …) that the
// Zentrale itself works; that service raises the alarm when the calls stop. So it is only sent
// while the parts that matter work: Run, which also finds silent customers, calls heartbeatTick,
// and the database has to be writable.

// HeartbeatSettings configure the call of an outside address in regular intervals.
type HeartbeatSettings struct {
	Enabled  bool   `json:"enabled"`
	URL      string `json:"url"`
	Interval int    `json:"interval"` // minutes, default 1
}

// HeartbeatStatus is the result of the last calls since the server started.
type HeartbeatStatus struct {
	LastOK int64  `json:"last_ok"`         // unix seconds, 0 = none yet
	Error  string `json:"error,omitempty"` // why the last call failed or was not made
}

const (
	keyHeartbeat   = "heartbeat_check"
	maxHeartbeat   = 60 // minutes
	heartbeatRetry = time.Minute
	// heartbeatFails: a single lost call is no event, the outside service waits longer, too
	heartbeatFails = 2
)

var heartbeatClient = &http.Client{Timeout: 20 * time.Second, CheckRedirect: heartbeatRedirect}

// heartbeatRedirect follows a redirect only on the same server, or from http to https there: the
// address carries a token, which the client would hand to another one as the referrer, and the 200
// of some other page is no sign that the heartbeat arrived.
func heartbeatRedirect(req *http.Request, via []*http.Request) error {
	from, to := via[len(via)-1].URL, req.URL
	same := to.Scheme == from.Scheme && strings.EqualFold(to.Host, from.Host)
	upgrade := from.Scheme == "http" && to.Scheme == "https" && strings.EqualFold(to.Hostname(), from.Hostname())
	if (same || upgrade) && len(via) <= 3 {
		return nil
	}
	return http.ErrUseLastResponse
}

type heartbeat struct {
	HeartbeatStatus
	fails int
	told  bool
}

// Heartbeat returns the state of the calls.
func (c *Core) Heartbeat() HeartbeatStatus {
	c.beatMu.Lock()
	defer c.beatMu.Unlock()
	return c.beat.HeartbeatStatus
}

// heartbeatTick sends the heartbeat when it is due (Run goroutine).
func (c *Core) heartbeatTick(ctx context.Context) {
	hs := c.Settings().Heartbeat
	now := c.Now()
	if !hs.Enabled || hs.URL == "" || c.Opt.PublicDemo {
		return
	}
	if again := c.beatReset.Swap(false); !again && now.Before(c.beatNext) {
		return
	}
	c.beatNext = now.Add(time.Duration(max(hs.Interval, 1)) * time.Minute)
	if err := c.healthy(now); err != nil {
		log.Printf("heartbeat not sent: %v", err)
		c.beatMu.Lock()
		c.beat.Error = "Nicht gesendet: " + err.Error()
		c.beatMu.Unlock()
		c.beatNext = now.Add(heartbeatRetry)
		return
	}
	c.running.Add(1)
	go func() {
		defer c.running.Done()
		err := sendHeartbeat(ctx, hs.URL, c.Opt.Version)
		if ctx.Err() == nil {
			c.noteHeartbeat(hs, err)
		}
	}()
}

// healthy reports why the Zentrale does not work, nil when it does.
func (c *Core) healthy(now time.Time) error {
	if err := c.St.SetSetting(keyHeartbeat, now.Unix()); err != nil {
		return fmt.Errorf("Die Datenbank ist nicht beschreibbar: %w", err)
	}
	return nil
}

func (c *Core) noteHeartbeat(hs HeartbeatSettings, err error) {
	if c.Settings().Heartbeat != hs {
		return // changed during the call
	}
	c.beatMu.Lock()
	b := &c.beat
	failed, works := false, false
	if err != nil {
		b.Error = err.Error()
		b.fails++
		if failed = b.fails == heartbeatFails && !b.told; failed {
			b.told = true
		}
		c.beatReset.Store(true) // again with the next tick
	} else {
		works = b.told
		*b = heartbeat{HeartbeatStatus: HeartbeatStatus{LastOK: c.Now().Unix()}}
	}
	c.beatMu.Unlock()
	switch {
	case failed:
		c.Event("warning", "Lebenszeichen", "Lebenszeichen kommt nicht an", err.Error()+" ("+hostOnly(hs.URL)+")", "", false)
	case works:
		c.Event("info", "Lebenszeichen", "Lebenszeichen kommt wieder an", hostOnly(hs.URL), "", false)
	}
}

// hostOnly leaves out path and query: these addresses carry their token there.
func hostOnly(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return "(ungültige Adresse)"
	}
	return u.Scheme + "://" + u.Host
}

// withoutURL drops the address from an error of net/http: it carries a token.
func withoutURL(err error) error {
	var ue *url.Error
	if errors.As(err, &ue) {
		return ue.Err
	}
	return err
}

func sendHeartbeat(ctx context.Context, addr, version string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, addr, nil)
	if err != nil {
		return fmt.Errorf("Ungültige Adresse: %w", withoutURL(err))
	}
	req.Header.Set("User-Agent", "PK95-Zentrale/"+version)
	res, err := heartbeatClient.Do(req)
	if err != nil {
		return fmt.Errorf("Gegenstelle nicht erreichbar: %w", withoutURL(err))
	}
	defer res.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 64<<10))
	if to, err := res.Location(); err == nil && res.StatusCode/100 == 3 {
		return fmt.Errorf("Die Adresse leitet weiter auf %s://%s (HTTP %d). Bitte die endgültige Adresse eintragen", to.Scheme, to.Host, res.StatusCode)
	}
	if res.StatusCode/100 != 2 {
		return fmt.Errorf("Gegenstelle antwortet mit HTTP %d", res.StatusCode)
	}
	return nil
}
