package notify

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// fakeSMTP is a mail server on loopback without TLS. It refuses recipients that begin with "bad",
// says nothing at all with silent, and with drop hangs up right after it has taken a mail.
type fakeSMTP struct {
	silent, drop bool
	accepted     chan struct{} // told about every connection, if set
	addr         *net.TCPAddr
	mails        atomic.Int32
}

func (f *fakeSMTP) start(t *testing.T) Settings {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { l.Close() })
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			go f.serve(c)
		}
	}()
	f.addr = l.Addr().(*net.TCPAddr)
	return Settings{MailEnabled: true, SMTPHost: "127.0.0.1", SMTPPort: f.addr.Port, SMTPSec: "none", MailFrom: "mon@example.org", MailTo: "it@example.org"}
}

func (f *fakeSMTP) serve(c net.Conn) {
	defer c.Close()
	r := bufio.NewReader(c)
	if f.accepted != nil {
		f.accepted <- struct{}{}
	}
	if f.silent {
		_, _ = r.ReadString('\n') // until the client gives up
		return
	}
	fmt.Fprint(c, "220 fake\r\n")
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return
		}
		switch {
		case strings.HasPrefix(line, "RCPT TO:<bad"):
			fmt.Fprint(c, "550 no such user\r\n")
		case strings.HasPrefix(line, "DATA"):
			fmt.Fprint(c, "354 go on\r\n")
			for line != ".\r\n" {
				if line, err = r.ReadString('\n'); err != nil {
					return
				}
			}
			f.mails.Add(1)
			fmt.Fprint(c, "250 queued\r\n")
			if f.drop {
				return
			}
		default:
			fmt.Fprint(c, "250 ok\r\n")
		}
	}
}

// A mail server that takes the connection and says nothing must not keep the webhook waiting.
func TestSendAtTheSameTime(t *testing.T) {
	f := &fakeSMTP{silent: true, accepted: make(chan struct{}, 1)}
	s := f.start(t)
	hooked := make(chan struct{}, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { hooked <- struct{}{} }))
	t.Cleanup(srv.Close)
	s.HookEnabled, s.HookKind, s.HookURL = true, "json", srv.URL
	go func() { _ = Send(context.Background(), s, Message{Title: "x"}) }()
	<-f.accepted
	select {
	case <-hooked: // while the mail still hangs
	case <-time.After(10 * time.Second):
		t.Fatal("the webhook waits for the mail server")
	}
}

func TestSendChannelErrors(t *testing.T) {
	s := Settings{MailEnabled: true, HookEnabled: true, HookKind: "json", HookURL: "http://127.0.0.1:1/"}
	ce := ChannelErrors(Send(context.Background(), s, Message{Severity: "info", Title: "x"}))
	if len(ce) != 2 || ce[0].Channel != ChannelMail || ce[1].Channel != ChannelHook {
		t.Fatalf("errors %v", ce)
	}
	if ChannelErrors(nil) != nil {
		t.Fatal("errors without an error")
	}
}

// Once the server has taken the mail, the end of the connection is no failed delivery.
func TestSendMailDroppedAfterData(t *testing.T) {
	f := &fakeSMTP{drop: true}
	s := f.start(t)
	if err := SendMail(s, Message{Title: "x"}, []string{"it@example.org"}); err != nil || f.mails.Load() != 1 {
		t.Fatalf("mails %d, error %v", f.mails.Load(), err)
	}
}

func TestSendMailRejected(t *testing.T) {
	f := &fakeSMTP{}
	s := f.start(t)
	err := SendMail(s, Message{Title: "x"}, []string{"bad1@example.org", "it@example.org"})
	var r *Rejected
	if !errors.As(err, &r) || strings.Join(r.To, ",") != "bad1@example.org" || f.mails.Load() != 1 {
		t.Fatalf("mails %d, error %v", f.mails.Load(), err)
	}
	// nobody left: not delivered
	err = SendMail(s, Message{Title: "x"}, []string{"bad1@example.org"})
	if err == nil || errors.As(err, &r) || f.mails.Load() != 1 {
		t.Fatalf("mails %d, error %v", f.mails.Load(), err)
	}
}
