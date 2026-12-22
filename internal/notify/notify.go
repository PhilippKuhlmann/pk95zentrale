// Package notify sends notifications by e-mail (SMTP), Telegram and to a webhook (ntfy, Gotify, generic JSON).
package notify

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/smtp"
	"net/textproto"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Settings configure the channels.
type Settings struct {
	MinSeverity string `json:"min_severity"` // info, warning, critical

	MailEnabled bool   `json:"mail_enabled"`
	SMTPHost    string `json:"smtp_host"`
	SMTPPort    int    `json:"smtp_port"`
	SMTPSec     string `json:"smtp_security"` // starttls, tls, none
	SMTPUser    string `json:"smtp_user"`
	SMTPPass    string `json:"smtp_password,omitempty"`
	MailFrom    string `json:"mail_from"`
	MailTo      string `json:"mail_to"`
	// MailLinks shows the "Details ansehen" button in mails – only useful when the
	// recipients can log in to the appliance (customers usually cannot).
	MailLinks bool `json:"mail_links"`

	HookEnabled bool   `json:"hook_enabled"`
	HookKind    string `json:"hook_kind"` // ntfy, gotify, json
	HookURL     string `json:"hook_url"`
	HookToken   string `json:"hook_token,omitempty"`

	TelegramEnabled bool   `json:"telegram_enabled"`
	TelegramToken   string `json:"telegram_token,omitempty"`
	TelegramChat    string `json:"telegram_chat"`
	TelegramFiles   bool   `json:"telegram_files"` // screenshots and reports as photos/files
}

// Defaults are the settings on first start.
func Defaults() Settings {
	return Settings{MinSeverity: "warning", SMTPPort: 587, SMTPSec: "starttls", HookKind: "ntfy", TelegramFiles: true}
}

// Message is one notification.
type Message struct {
	Severity string
	Source   string
	Title    string
	Body     string
	Details  *Details
	Host     string // name of the appliance
	URL      string // address of the web UI
	Version  string
	Time     time.Time
	// Attachments go along with the mail (Inline ones are shown in the HTML via cid:).
	Attachments []Attachment
}

// Attachment is a file sent with a mail.
type Attachment struct {
	Name        string
	ContentType string
	Data        []byte
	ContentID   string // set for inline images: <img src="cid:ContentID">
}

var rank = map[string]int{"info": 0, "warning": 1, "critical": 2}

// Wants reports whether a message of that severity should be sent.
func (s Settings) Wants(sev string) bool { return rank[sev] >= rank[s.MinSeverity] }

// The channels, named as in the UI.
const (
	ChannelMail     = "E-Mail"
	ChannelHook     = "Webhook"
	ChannelTelegram = "Telegram"
)

// Channels lists the enabled channels.
func (s Settings) Channels() []string {
	var out []string
	if s.MailEnabled {
		out = append(out, ChannelMail)
	}
	if s.HookEnabled {
		out = append(out, ChannelHook)
	}
	if s.TelegramEnabled {
		out = append(out, ChannelTelegram)
	}
	return out
}

// ChannelError is the error of one channel.
type ChannelError struct {
	Channel string
	Err     error
}

func (e *ChannelError) Error() string { return e.Channel + ": " + e.Err.Error() }
func (e *ChannelError) Unwrap() error { return e.Err }

// ChannelErrors returns the channels that failed in an error of Send.
func ChannelErrors(err error) []*ChannelError {
	if ce, ok := err.(*ChannelError); ok {
		return []*ChannelError{ce}
	}
	var out []*ChannelError
	if j, ok := err.(interface{ Unwrap() []error }); ok {
		for _, e := range j.Unwrap() {
			out = append(out, ChannelErrors(e)...)
		}
	}
	return out
}

// Send delivers the message to all enabled channels at the same time, so one that hangs does not
// hold up the others, and joins their errors in the order of Channels (ChannelErrors).
func Send(ctx context.Context, s Settings, m Message) error {
	channels := s.Channels()
	errs := make([]error, len(channels))
	var wg sync.WaitGroup
	for i, ch := range channels {
		wg.Go(func() {
			if err := sendChannel(ctx, ch, s, m); err != nil {
				errs[i] = &ChannelError{ch, err}
			}
		})
	}
	wg.Wait()
	return errors.Join(errs...)
}

func sendChannel(ctx context.Context, channel string, s Settings, m Message) error {
	switch channel {
	case ChannelMail:
		return SendMail(s, m, Recipients(s.MailTo))
	case ChannelHook:
		return sendHook(ctx, s, m)
	case ChannelTelegram:
		return sendTelegram(ctx, s, m)
	}
	return nil
}

// Recipients splits a comma separated list of addresses.
func Recipients(list string) []string {
	var to []string
	for _, t := range strings.Split(list, ",") {
		if t = strings.TrimSpace(t); t != "" {
			to = append(to, t)
		}
	}
	return to
}

// Rejected is the error of a mail that went out, but not to all: the server refused the
// addresses To. The others have it.
type Rejected struct {
	To  []string
	Err error // the answers of the server
}

func (e *Rejected) Error() string {
	return "Empfänger vom Mailserver abgelehnt: " + strings.Join(e.To, ", ") + " (" + strings.ReplaceAll(e.Err.Error(), "\n", "; ") + ")"
}

func (e *Rejected) Unwrap() error { return e.Err }

// SendMail sends m by e-mail to the given addresses with the SMTP settings of s (whether or
// not mail notifications are switched on). When the server refuses some of the addresses, the
// others still get the mail and the error is a *Rejected.
func SendMail(s Settings, m Message, to []string) error {
	if s.SMTPHost == "" || len(to) == 0 || s.MailFrom == "" {
		return errors.New("Server, Absender und Empfänger angeben")
	}
	addr := net.JoinHostPort(s.SMTPHost, strconv.Itoa(s.SMTPPort))
	msg := BuildMail(s, m, to)

	dialer := &net.Dialer{Timeout: 15 * time.Second}
	var conn net.Conn
	var err error
	tlsCfg := &tls.Config{ServerName: s.SMTPHost, MinVersion: tls.VersionTLS12}
	if s.SMTPSec == "tls" {
		conn, err = tls.DialWithDialer(dialer, "tcp", addr, tlsCfg)
	} else {
		conn, err = dialer.Dial("tcp", addr)
	}
	if err != nil {
		return err
	}
	_ = conn.SetDeadline(time.Now().Add(3 * time.Minute)) // attachments can be a few MB
	c, err := smtp.NewClient(conn, s.SMTPHost)
	if err != nil {
		conn.Close()
		return err
	}
	defer c.Close()
	if s.SMTPSec == "starttls" {
		if err := c.StartTLS(tlsCfg); err != nil {
			return fmt.Errorf("STARTTLS: %w", err)
		}
	}
	if s.SMTPUser != "" {
		if err := c.Auth(smtp.PlainAuth("", s.SMTPUser, s.SMTPPass, s.SMTPHost)); err != nil {
			return fmt.Errorf("Anmeldung: %w", err)
		}
	}
	if err := c.Mail(s.MailFrom); err != nil {
		return err
	}
	var refused []string
	var answers []error
	for _, t := range to {
		if err := c.Rcpt(t); err != nil {
			var answer *textproto.Error
			if !errors.As(err, &answer) {
				return err // no answer: the connection is gone
			}
			refused, answers = append(refused, t), append(answers, err)
		}
	}
	if len(refused) == len(to) {
		return fmt.Errorf("Kein Empfänger angenommen: %w", errors.Join(answers...))
	}
	w, err := c.Data()
	if err != nil {
		return err
	}
	if _, err := w.Write(msg); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	// The server has taken the mail: how the connection ends says nothing about it any more.
	_ = c.Quit()
	if len(refused) > 0 {
		return &Rejected{To: refused, Err: errors.Join(answers...)}
	}
	return nil
}

func mimeHeader(s string) string {
	for _, r := range s {
		if r > 127 {
			return "=?utf-8?B?" + b64(s) + "?="
		}
	}
	return s
}

// hookRedirect follows a redirect only when the message arrives there and the token stays with its
// server: 307 and 308 keep the POST (many proxies send them from http to https), after 301 to 303
// the client would send a GET without the message and take the 200 for it as delivered.
func hookRedirect(req *http.Request, via []*http.Request) error {
	from, to := via[len(via)-1].URL, req.URL
	code := req.Response.StatusCode
	keeps := code == http.StatusTemporaryRedirect || code == http.StatusPermanentRedirect
	same := to.Scheme == from.Scheme && strings.EqualFold(to.Host, from.Host)
	upgrade := from.Scheme == "http" && to.Scheme == "https" && strings.EqualFold(to.Hostname(), from.Hostname())
	if keeps && (same || upgrade) && len(via) <= 3 {
		return nil
	}
	return http.ErrUseLastResponse
}

// withoutURL drops the address from an error of net/http: it may contain a token.
func withoutURL(err error) error {
	var ue *url.Error
	if errors.As(err, &ue) {
		return ue.Err
	}
	return err
}

func sendHook(ctx context.Context, s Settings, m Message) error {
	if s.HookURL == "" {
		return errors.New("keine URL")
	}
	var req *http.Request
	var err error
	prio := map[string]string{"info": "3", "warning": "4", "critical": "5"}[m.Severity]
	switch s.HookKind {
	case "ntfy":
		req, err = http.NewRequestWithContext(ctx, http.MethodPost, s.HookURL, strings.NewReader(hookText(m)))
		if err == nil {
			req.Header.Set("Title", mimeHeader("PK95 Monitoring: "+m.Title))
			req.Header.Set("Priority", prio)
			req.Header.Set("Tags", map[string]string{"ok": "white_check_mark", "warning": "warning", "error": "x"}[m.Details.StatusOf(m.Severity)])
			if m.URL != "" {
				req.Header.Set("Click", m.URL+linkPath(m))
			}
			if s.HookToken != "" {
				req.Header.Set("Authorization", "Bearer "+s.HookToken)
			}
		}
	case "gotify":
		body, _ := json.Marshal(map[string]any{"title": "PK95 Monitoring: " + m.Title, "message": hookText(m), "priority": map[string]int{"info": 2, "warning": 5, "critical": 8}[m.Severity]})
		// The application token goes in Gotify's header, not into the URL (proxy and
		// server logs record URLs).
		req, err = http.NewRequestWithContext(ctx, http.MethodPost, s.HookURL, bytes.NewReader(body))
		if err == nil {
			req.Header.Set("Content-Type", "application/json")
			if s.HookToken != "" {
				req.Header.Set("X-Gotify-Key", s.HookToken)
			}
		}
	default:
		body, _ := json.Marshal(map[string]any{"source": "pk95monitoring", "severity": m.Severity, "status": m.Details.StatusOf(m.Severity),
			"title": m.Title, "body": m.Body, "details": m.Details, "host": m.Host, "ts": time.Now().Unix()})
		req, err = http.NewRequestWithContext(ctx, http.MethodPost, s.HookURL, bytes.NewReader(body))
		if err == nil {
			req.Header.Set("Content-Type", "application/json")
			if s.HookToken != "" {
				req.Header.Set("Authorization", "Bearer "+s.HookToken)
			}
		}
	}
	if err != nil {
		return withoutURL(err)
	}
	hc := &http.Client{Timeout: 20 * time.Second, CheckRedirect: hookRedirect}
	resp, err := hc.Do(req)
	if err != nil {
		return fmt.Errorf("%s nicht erreichbar: %w", req.URL.Host, withoutURL(err))
	}
	defer resp.Body.Close()
	if to, err := resp.Location(); err == nil && resp.StatusCode >= 300 && resp.StatusCode < 400 {
		// only scheme and host: the path may be a secret
		return fmt.Errorf("die Adresse leitet weiter auf %s://%s (HTTP %d) – bitte die endgültige Adresse eintragen", to.Scheme, to.Host, resp.StatusCode)
	}
	if resp.StatusCode >= 300 {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 300))
		return fmt.Errorf("HTTP %d %s", resp.StatusCode, strings.TrimSpace(string(b)))
	}
	return nil
}

// hookText is the push message: the text version without the title (it is the push title).
func hookText(m Message) string {
	t := Text(m)
	if i := strings.Index(t, "\n"); i >= 0 {
		t = t[i+1:]
	}
	if len(t) > 3500 {
		t = t[:3500] + "\n…"
	}
	return strings.TrimSpace(t)
}

// BuildMail renders the complete MIME message:
//
//	multipart/mixed
//	├─ multipart/related
//	│  ├─ multipart/alternative (text/plain, text/html)
//	│  └─ inline images (Content-ID)
//	└─ attachments
func BuildMail(s Settings, m Message, to []string) []byte {
	if !s.MailLinks {
		m.URL = "" // recipients cannot open the appliance: no button, no link
	}
	var inline, files []Attachment
	for _, a := range m.Attachments {
		if a.ContentID != "" {
			inline = append(inline, a)
		} else {
			files = append(files, a)
		}
	}
	id := fmt.Sprint(time.Now().UnixNano())
	bMixed, bRel, bAlt := "pk95-mix-"+id, "pk95-rel-"+id, "pk95-alt-"+id
	var b bytes.Buffer
	fmt.Fprintf(&b, "From: %s\r\nTo: %s\r\nSubject: %s\r\nDate: %s\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=%q\r\n\r\n",
		s.MailFrom, strings.Join(to, ", "), mimeHeader(Subject(m)), time.Now().Format(time.RFC1123Z), bMixed)
	fmt.Fprintf(&b, "--%s\r\nContent-Type: multipart/related; boundary=%q\r\n\r\n", bMixed, bRel)
	fmt.Fprintf(&b, "--%s\r\nContent-Type: multipart/alternative; boundary=%q\r\n\r\n", bRel, bAlt)
	for _, part := range []struct{ ctype, body string }{{"text/plain", Text(m)}, {"text/html", HTML(m)}} {
		fmt.Fprintf(&b, "--%s\r\nContent-Type: %s; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n", bAlt, part.ctype)
		writeB64(&b, []byte(part.body))
	}
	fmt.Fprintf(&b, "--%s--\r\n", bAlt)
	for _, a := range inline {
		fmt.Fprintf(&b, "--%s\r\nContent-Type: %s; name=%q\r\nContent-Transfer-Encoding: base64\r\nContent-ID: <%s>\r\nContent-Disposition: inline; filename=%q\r\n\r\n",
			bRel, a.ContentType, a.Name, a.ContentID, a.Name)
		writeB64(&b, a.Data)
	}
	fmt.Fprintf(&b, "--%s--\r\n", bRel)
	for _, a := range files {
		fmt.Fprintf(&b, "--%s\r\nContent-Type: %s; name=%q\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename=%q\r\n\r\n",
			bMixed, a.ContentType, a.Name, a.Name)
		writeB64(&b, a.Data)
	}
	fmt.Fprintf(&b, "--%s--\r\n", bMixed)
	return b.Bytes()
}

func writeB64(b *bytes.Buffer, data []byte) {
	enc := base64.StdEncoding.EncodeToString(data)
	for len(enc) > 76 {
		b.WriteString(enc[:76] + "\r\n")
		enc = enc[76:]
	}
	b.WriteString(enc + "\r\n")
}
