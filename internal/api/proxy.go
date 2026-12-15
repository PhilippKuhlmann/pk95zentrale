package api

import (
	"fmt"
	"net/http"
	"net/netip"
	"strings"
)

// ParseTrustedProxies reads PK95_TRUSTED_PROXIES: addresses and CIDR ranges separated by
// commas ("" = none).
func ParseTrustedProxies(list string) ([]netip.Prefix, error) {
	var out []netip.Prefix
	for _, e := range strings.Split(list, ",") {
		if e = strings.TrimSpace(e); e == "" {
			continue
		}
		p, err := netip.ParsePrefix(e)
		if err != nil {
			a, aerr := netip.ParseAddr(e)
			if aerr != nil {
				return nil, fmt.Errorf("%q is neither an IP address nor a CIDR range", e)
			}
			a = a.Unmap()
			p = netip.PrefixFrom(a, a.BitLen())
		}
		out = append(out, p.Masked())
	}
	return out, nil
}

func (s *Server) trusted(a netip.Addr) bool {
	for _, p := range s.Opt.TrustedProxies {
		if p.Contains(a) {
			return true
		}
	}
	return false
}

func parseAddr(v string) (netip.Addr, error) {
	a, err := netip.ParseAddr(strings.TrimSpace(v))
	return a.Unmap().WithZone(""), err
}

// fromProxy reports whether the X-Forwarded-* headers of the request count: the direct
// peer is one of the trusted proxies, or – when none are configured – has a loopback or
// private address, i.e. is possibly a reverse proxy.
func (s *Server) fromProxy(r *http.Request) bool {
	a, err := parseAddr(remoteIP(r))
	if err != nil {
		return false
	}
	if len(s.Opt.TrustedProxies) > 0 {
		return s.trusted(a)
	}
	return a.IsLoopback() || a.IsPrivate()
}

// forwardedFor is the client behind trusted proxies: from the right, the first address in
// X-Forwarded-For that is not a trusted proxy itself. Everything left of it is the client's
// own claim. A missing or invalid header gives the direct peer.
func (s *Server) forwardedFor(r *http.Request) string {
	peer := remoteIP(r)
	if !s.fromProxy(r) {
		return peer
	}
	chain := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	for i := len(chain) - 1; i >= 0; i-- {
		a, err := parseAddr(chain[i])
		if err != nil {
			return peer
		}
		if !s.trusted(a) {
			return a.String()
		}
	}
	return peer
}
