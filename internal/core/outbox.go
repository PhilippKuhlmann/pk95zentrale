package core

import (
	"context"
	"errors"
	"fmt"
	"log"
	"slices"
	"strings"
	"sync"
	"time"

	"pk95zentrale/internal/model"
	"pk95zentrale/internal/notify"
	"pk95zentrale/internal/store"
)

// The outbox makes sure a notification arrives: the line or the mail server is often down in the
// very moment something breaks. Every message is stored before the first attempt and removed when
// all its channels delivered it. Failed channels are tried again (outboxPauses); a message about
// an outage or alert that is over or was reported again meanwhile is dropped. The store keeps no
// secrets of the channels: every attempt uses the current settings. Same behaviour as PK95
// Monitoring (internal/core/outbox.go there). The public demo has none: it sends no messages.

const (
	kindOutbox   = store.KindOutbox
	outboxMaxAge = 24 * 3600 // seconds after which an undelivered message is given up
	outboxMax    = 500       // messages kept; the oldest are given up first
)

// outboxPauses are the waits between the attempts; the last one repeats.
var outboxPauses = []time.Duration{time.Minute, 5 * time.Minute, 15 * time.Minute, time.Hour}

// msgRef is what a message is about; the zero value stands for nothing that can end.
type msgRef struct {
	Instance string `json:"instance,omitempty"` // reachability of the instance …
	Alert    string `json:"alert,omitempty"`    // … or, when set, this alert of it
}

// alertRef names an alert by its number and its check: a container that was set up anew counts
// from the start again.
func alertRef(a store.Alert) msgRef {
	return msgRef{a.InstanceID, fmt.Sprintf("%d %s %s", a.RemoteID, a.DeviceID, a.CheckKey)}
}

// outItem is one message with the channels that still have to deliver it.
type outItem struct {
	ID       string         `json:"id"`
	Channels []string       `json:"channels"` // notify.ChannelMail, …
	MailTo   string         `json:"mail_to"`
	Msg      notify.Message `json:"msg"`
	Ref      msgRef         `json:"ref"`
	End      bool           `json:"end,omitempty"` // tells that it is over ("Wieder OK")
	Tries    int            `json:"tries"`
	Created  int64          `json:"created"`
	Next     int64          `json:"next"` // time of the next attempt

	idle chan struct{} // while an attempt is running: closed when it is over
}

type outbox struct {
	mu    sync.Mutex // may be taken while holding Core.mu
	items map[string]*outItem
}

// loadOutbox reads the messages the last run could not deliver.
func (c *Core) loadOutbox() error {
	c.out.items = map[string]*outItem{}
	if c.Opt.PublicDemo {
		return nil
	}
	list, err := store.List[outItem](c.St, kindOutbox)
	if err != nil {
		return err
	}
	for _, it := range list {
		c.out.items[it.ID] = &it
	}
	return nil
}

// eventAbout is event for something that ends some day (end: it does so now).
func (c *Core) eventAbout(ref msgRef, end bool, severity, source, title, body string, notifyIt bool, gate string) {
	c.event(severity, source, title, body, ref.Instance, false, gate)
	ns := c.Settings().Notify
	if !notifyIt || c.Opt.PublicDemo || !channelsOn(ns) || !ns.Wants(gate) {
		return
	}
	it, before := c.enqueue(ns, c.message(severity, source, title, body), ref, end)
	c.notifyWG.Add(1)
	go func() {
		defer c.notifyWG.Done()
		// "Wieder OK" must not overtake "Kritisch"; a stuck channel must not hold it for long
		limit := time.After(notifyTimeout)
		for _, idle := range before {
			select {
			case <-idle:
			case <-limit:
			}
		}
		if len(before) > 0 { // what failed just now is out of date
			c.out.mu.Lock()
			drop := c.supersedeLocked(it)
			c.out.mu.Unlock()
			c.forget(drop)
		}
		ctx, cancel := context.WithTimeout(context.Background(), notifyTimeout)
		defer cancel()
		c.attempt(ctx, it)
	}()
}

// deliver sends m with the channels of ns and leaves what fails to the outbox.
func (c *Core) deliver(ctx context.Context, ns notify.Settings, m notify.Message) {
	if c.Opt.PublicDemo {
		return
	}
	it, _ := c.enqueue(ns, m, msgRef{}, false)
	c.attempt(ctx, it)
}

// enqueue stores m for its first attempt, which the caller has to make. before are the attempts
// running right now for messages about the same.
func (c *Core) enqueue(ns notify.Settings, m notify.Message, ref msgRef, end bool) (it *outItem, before []chan struct{}) {
	now := c.Now().Unix()
	it = &outItem{ID: newID() + newID(), Channels: ns.Channels(), Msg: m, Ref: ref, End: end, Created: now, Next: now, idle: make(chan struct{})}
	if ns.MailEnabled {
		it.MailTo = ns.MailTo
	}
	c.out.mu.Lock()
	drop := c.supersedeLocked(it)
	for _, o := range c.out.items {
		if o.idle != nil && ref != (msgRef{}) && o.Ref == ref {
			before = append(before, o.idle)
		}
	}
	c.out.items[it.ID] = it
	for len(c.out.items) > outboxMax {
		oldest := it
		for _, o := range c.out.items {
			if o.idle == nil && (oldest == it || o.Created < oldest.Created) {
				oldest = o
			}
		}
		if oldest == it {
			break // everything else is being sent right now
		}
		delete(c.out.items, oldest.ID)
		drop = append(drop, oldest.ID)
		log.Printf("notify: outbox full, given up: %s", oldest.Msg.Title)
	}
	stored := *it
	c.out.mu.Unlock()
	c.forget(drop)
	// Stored before the first attempt: a server that stops meanwhile sends it after the start.
	c.store(stored)
	return it, before
}

// supersedeLocked drops the waiting messages about the same whose channels and recipients all get
// the new message: it says how things are now. The caller removes them from the store.
func (c *Core) supersedeLocked(it *outItem) (drop []string) {
	if it.Ref == (msgRef{}) {
		return nil
	}
	to := notify.Recipients(strings.ToLower(it.MailTo))
	for id, o := range c.out.items {
		if o == it || o.Ref != it.Ref || o.idle != nil {
			continue
		}
		covered := !slices.ContainsFunc(o.Channels, func(ch string) bool { return !slices.Contains(it.Channels, ch) })
		if slices.Contains(o.Channels, notify.ChannelMail) {
			covered = covered && !slices.ContainsFunc(notify.Recipients(strings.ToLower(o.MailTo)), func(a string) bool { return !slices.Contains(to, a) })
		}
		if covered {
			delete(c.out.items, id)
			drop = append(drop, id)
		}
	}
	return drop
}

func (c *Core) store(it outItem) {
	if err := c.St.Put(kindOutbox, it.ID, it); err != nil {
		log.Printf("outbox: %v", err)
	}
}

func (c *Core) forget(ids []string) {
	for _, id := range ids {
		if err := c.St.Delete(kindOutbox, id); err != nil {
			log.Printf("outbox: %v", err)
		}
	}
}

// attempt tries to deliver it (idle set by the caller) over its channels.
func (c *Core) attempt(ctx context.Context, it *outItem) {
	ns := c.Settings().Notify
	ns.MailEnabled = ns.MailEnabled && slices.Contains(it.Channels, notify.ChannelMail)
	ns.HookEnabled = ns.HookEnabled && slices.Contains(it.Channels, notify.ChannelHook)
	ns.TelegramEnabled = ns.TelegramEnabled && slices.Contains(it.Channels, notify.ChannelTelegram)
	ns.MailTo = it.MailTo
	if !channelsOn(ns) { // the channels were switched off meanwhile
		c.done(it)
		return
	}
	m := it.Msg
	if it.Tries > 0 {
		m.Details = &notify.Details{Note: fmt.Sprintf("Diese Meldung kommt verspätet: Sie ist von %s und ließ sich vorher nicht zustellen.",
			time.Unix(it.Created, 0).Format("02.01.2006 15:04"))}
	}
	err := c.Notify(ctx, ns, m)
	failed := undelivered(ns, err)
	if err == nil {
		c.notifyFail.Store(false)
	} else {
		log.Printf("notify: %v", err)
		if c.notifyFail.CompareAndSwap(false, true) {
			body := err.Error()
			if len(failed) > 0 {
				body += "\nDie Zustellung wird wiederholt."
			}
			c.notifyEvent("Benachrichtigung fehlgeschlagen", body)
		}
	}
	if len(failed) == 0 {
		c.done(it)
		return
	}
	now := c.Now().Unix()
	if now-it.Created >= outboxMaxAge {
		c.done(it)
		c.notifyEvent("Benachrichtigung aufgegeben", fmt.Sprintf("%s: %s\nNach 24 Stunden nicht zugestellt über: %s.", it.Msg.Source, it.Msg.Title, strings.Join(failed, ", ")))
		return
	}
	c.out.mu.Lock()
	it.Next = now + int64(outboxPauses[min(it.Tries, len(outboxPauses)-1)].Seconds())
	it.Channels, it.Tries = failed, it.Tries+1
	stored := *it
	c.out.mu.Unlock()
	c.store(stored)
	c.release(it) // only now: whoever drops the message deletes it from the store, too
}

func (c *Core) release(it *outItem) {
	c.out.mu.Lock()
	close(it.idle)
	it.idle = nil
	c.out.mu.Unlock()
}

func (c *Core) done(it *outItem) {
	c.out.mu.Lock()
	delete(c.out.items, it.ID)
	c.out.mu.Unlock()
	c.forget([]string{it.ID})
	c.release(it)
}

// notifyEvent logs a problem of the notifications themselves (never notified).
func (c *Core) notifyEvent(title, body string) {
	if _, err := c.St.AddEvent(store.Event{TS: c.Now().Unix(), Severity: "warning", Source: "Benachrichtigung", Title: title, Body: body}); err != nil {
		log.Printf("event: %v", err)
	}
}

// undelivered lists the channels of ns that did not deliver the message. A mail some of its
// recipients were refused for did go out to the others: trying again would send it twice.
func undelivered(ns notify.Settings, err error) []string {
	if err == nil {
		return nil
	}
	list := notify.ChannelErrors(err)
	if len(list) == 0 { // not from a single channel: all of them
		return ns.Channels()
	}
	var out []string
	for _, ce := range list {
		var rej *notify.Rejected
		if !errors.As(ce.Err, &rej) {
			out = append(out, ce.Channel)
		}
	}
	return out
}

// outboxTick sends the waiting messages that are due. One about an outage or alert that is over
// is dropped: its end is a message of its own.
func (c *Core) outboxTick(ctx context.Context) {
	c.out.mu.Lock()
	n := len(c.out.items)
	c.out.mu.Unlock()
	if n == 0 {
		return
	}
	active, err := c.St.ActiveAlerts(ctx)
	if err != nil {
		log.Printf("outbox: %v", err)
		return
	}
	open := map[msgRef]bool{}
	for _, a := range active {
		open[alertRef(a)] = true
	}
	c.mu.Lock()
	for id, st := range c.st {
		open[msgRef{Instance: id}] = st.State == model.StateOffline
	}
	c.mu.Unlock()
	now := c.Now().Unix()
	var due []*outItem
	var drop []string
	c.out.mu.Lock()
	for id, it := range c.out.items {
		if it.idle != nil {
			continue
		}
		if it.Ref != (msgRef{}) && !it.End && !open[it.Ref] {
			delete(c.out.items, id)
			drop = append(drop, id)
			continue
		}
		// a clock set back must not hold a message for longer than its pause
		if it.Next > now && it.Next-now <= int64(outboxPauses[len(outboxPauses)-1].Seconds()) {
			continue
		}
		it.idle = make(chan struct{})
		due = append(due, it)
	}
	c.out.mu.Unlock()
	c.forget(drop)
	if len(due) == 0 {
		return
	}
	slices.SortFunc(due, func(a, b *outItem) int { return int(a.Created - b.Created) })
	c.notifyWG.Add(1)
	go func() { // one after another: after a long outage many may wait
		defer c.notifyWG.Done()
		for _, it := range due {
			if ctx.Err() != nil { // the server stops: they are stored
				c.release(it)
				continue
			}
			actx, cancel := context.WithTimeout(context.WithoutCancel(ctx), notifyTimeout)
			c.attempt(actx, it)
			cancel()
		}
	}()
}
