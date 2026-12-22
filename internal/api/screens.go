package api

import (
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"pk95zentrale/internal/core"
	"pk95zentrale/internal/store"
)

// Screens show dashboards on a TV, e.g. with a Raspberry Pi, without an account. The page is
// /screen#<token>: the secret stands behind the #, so browsers send it neither in the request
// line nor as a referrer and it does not end up in logs. web/app.js sends it as a bearer token.
// It opens only the two routes below, and of the data only the dashboards chosen for it.

const (
	maxScreens = 50
	screenRate = 240 // requests per minute and address: several TVs may share one
)

type window struct {
	start time.Time
	n     int
}

// allow counts a request of ip in the current one-minute window.
func (s *Server) allow(ip string, now time.Time) bool {
	s.limMu.Lock()
	defer s.limMu.Unlock()
	if len(s.hits) > 10000 {
		for k, v := range s.hits {
			if now.Sub(v.start) >= time.Minute {
				delete(s.hits, k)
			}
		}
	}
	h := s.hits[ip]
	if h == nil || now.Sub(h.start) >= time.Minute {
		h = &window{start: now}
		s.hits[ip] = h
	}
	h.n++
	return h.n <= screenRate
}

// screen requires the secret of a screen's link.
func (s *Server) screen(next func(http.ResponseWriter, *http.Request, store.Screen)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.allow(s.clientIP(r), time.Now()) {
			w.Header().Set("Retry-After", "60")
			writeErr(w, http.StatusTooManyRequests, "Zu viele Anfragen. Bitte eine Minute warten.")
			return
		}
		tok := bearer(r)
		if tok == "" {
			writeErr(w, http.StatusUnauthorized, "Der Link ist unvollständig.")
			return
		}
		sc, err := s.C.St.CheckScreen(tok)
		if errors.Is(err, store.ErrNotFound) {
			writeErr(w, http.StatusUnauthorized, "Dieser Link gilt nicht (mehr).")
			return
		}
		if err != nil {
			internalErr(w, "screen", err)
			return
		}
		next(w, r, sc)
	}
}

// screenBoard is a dashboard of a screen; the screen may force it to be anonymous.
func (s *Server) screenBoard(sc store.Screen, id string) (core.Board, error) {
	b, err := s.C.Board(id)
	b.Anonymous = b.Anonymous || sc.Anonymous
	return b, err
}

type screenOut struct {
	Name     string       `json:"name"`
	Instance string       `json:"instance"` // name of the Zentrale
	Version  string       `json:"version"`  // the page reloads itself after an update
	Seconds  int          `json:"seconds"`
	Theme    string       `json:"theme"`
	Boards   []core.Board `json:"boards"`
	Crit     int          `json:"crit"` // unreachable customers and open critical alerts
	Warn     int          `json:"warn"`
}

func (s *Server) sendScreen(w http.ResponseWriter, r *http.Request, sc store.Screen, boards []core.Board) {
	out := screenOut{Name: sc.Name, Instance: s.C.Name(), Version: s.C.Opt.Version, Seconds: sc.Seconds, Theme: sc.Theme, Boards: []core.Board{}}
	var err error
	if out.Crit, out.Warn, err = s.C.BoardAlarms(r.Context(), boards); err != nil {
		internalErr(w, "screen", err)
		return
	}
	anon := sc.Anonymous
	for _, b := range boards {
		out.Boards = append(out.Boards, s.C.PublicBoard(b))
		anon = anon || b.Anonymous
	}
	if anon {
		out.Name = s.C.PublicName(out.Name)
	}
	writeJSON(w, http.StatusOK, out)
}

// screenConfig answers what the screen shows, without the values.
func (s *Server) screenConfig(w http.ResponseWriter, r *http.Request, sc store.Screen) {
	var boards []core.Board
	for _, id := range sc.Boards {
		b, err := s.screenBoard(sc, id)
		if errors.Is(err, store.ErrNotFound) {
			continue // deleted since
		}
		if err != nil {
			internalErr(w, "screen", err)
			return
		}
		boards = append(boards, b)
	}
	s.sendScreen(w, r, sc, boards)
}

// screenData answers the values of one of its dashboards.
func (s *Server) screenData(w http.ResponseWriter, r *http.Request, sc store.Screen) {
	id := r.PathValue("id")
	if !slices.Contains(sc.Boards, id) {
		writeErr(w, http.StatusNotFound, "Nicht gefunden.")
		return
	}
	b, err := s.screenBoard(sc, id)
	if err != nil {
		fail(w, err)
		return
	}
	s.sendBoardData(w, r, b)
}

// boardScreen is the screen of one dashboard for a signed-in user ("Vollbild").
func (s *Server) boardScreen(w http.ResponseWriter, r *http.Request) {
	b, err := s.C.Board(r.PathValue("id"))
	if err != nil {
		fail(w, err)
		return
	}
	s.sendScreen(w, r, store.Screen{Name: b.Name, Seconds: 30}, []core.Board{b})
}

// ---- management ----

// screenReply answers the list; with a new token also the link, the only time it is shown.
func (s *Server) screenReply(w http.ResponseWriter, token string) {
	list, err := s.C.St.Screens()
	if err != nil {
		internalErr(w, "screens", err)
		return
	}
	out := map[string]any{"screens": list}
	if token != "" {
		out["path"], out["base"] = "/screen#"+token, s.C.PublicURL()
		if s.Opt.PubKeyPin != "" && !s.Opt.Trusted {
			out["pin"] = s.Opt.PubKeyPin // for the browser of the TV, which does not know our own certificate
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) listScreens(w http.ResponseWriter, r *http.Request) { s.screenReply(w, "") }

// screenFromPath finds the screen of the route.
func (s *Server) screenFromPath(w http.ResponseWriter, r *http.Request) (store.Screen, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusNotFound, "Nicht gefunden.")
		return store.Screen{}, false
	}
	sc, err := s.C.St.Screen(id)
	if err != nil {
		fail(w, err)
		return sc, false
	}
	return sc, true
}

func (s *Server) screenEvent(r *http.Request, name, what string) {
	s.C.Event("info", "System", "Fernseher „"+name+"“ "+what, "Von "+currentUser(r).Username+".", "", false)
}

// saveScreen creates (POST) or changes (PUT /{id}) a screen.
func (s *Server) saveScreen(w http.ResponseWriter, r *http.Request) {
	var sc store.Screen
	if r.Method == http.MethodPut {
		old, ok := s.screenFromPath(w, r)
		if !ok {
			return
		}
		sc.ID = old.ID
	}
	var in struct {
		Name      string   `json:"name"`
		Boards    []string `json:"boards"`
		Seconds   int      `json:"seconds"`
		Theme     string   `json:"theme"`
		Anonymous bool     `json:"anonymous"`
	}
	if !decode(w, r, &in) {
		return
	}
	sc.Name, sc.Boards, sc.Seconds, sc.Theme, sc.Anonymous = strings.TrimSpace(in.Name), in.Boards, in.Seconds, in.Theme, in.Anonymous
	errs := map[string]string{}
	if sc.Name == "" || len([]rune(sc.Name)) > 64 {
		errs["name"] = "Name mit 1 bis 64 Zeichen angeben."
	}
	if sc.Seconds < 10 || sc.Seconds > 3600 {
		errs["seconds"] = "10 bis 3600 Sekunden."
	}
	if sc.Theme != "dark" && sc.Theme != "light" {
		errs["theme"] = "Erscheinungsbild wählen."
	}
	if len(sc.Boards) == 0 || len(sc.Boards) > 20 {
		errs["boards"] = "1 bis 20 Dashboards wählen."
	}
	for i, id := range sc.Boards {
		if _, err := s.C.Board(id); err != nil || slices.Contains(sc.Boards[:i], id) {
			errs["boards"] = "Ein gewähltes Dashboard gibt es nicht mehr. Bitte die Seite neu laden."
			break
		}
	}
	if sc.ID == 0 {
		list, err := s.C.St.Screens()
		if err != nil {
			internalErr(w, "save screen", err)
			return
		}
		if len(list) >= maxScreens {
			errs["name"] = "Höchstens " + strconv.Itoa(maxScreens) + " Fernseher."
		}
	}
	if fieldErrs(w, errs) {
		return
	}
	var (
		tok string
		err error
	)
	what := "geändert"
	if sc.ID == 0 {
		what = "eingerichtet"
		tok, sc, err = s.C.St.CreateScreen(sc)
	} else {
		err = s.C.St.SaveScreen(sc)
	}
	if err != nil {
		fail(w, err)
		return
	}
	s.screenEvent(r, sc.Name, what)
	s.screenReply(w, tok)
}

// rotateScreen replaces the link of a screen.
func (s *Server) rotateScreen(w http.ResponseWriter, r *http.Request) {
	sc, ok := s.screenFromPath(w, r)
	if !ok {
		return
	}
	tok, err := s.C.St.RotateScreen(sc.ID)
	if err != nil {
		fail(w, err)
		return
	}
	s.screenEvent(r, sc.Name, "hat einen neuen Link")
	s.screenReply(w, tok)
}

func (s *Server) deleteScreen(w http.ResponseWriter, r *http.Request) {
	sc, ok := s.screenFromPath(w, r)
	if !ok {
		return
	}
	if err := s.C.St.DeleteScreen(sc.ID); err != nil {
		fail(w, err)
		return
	}
	s.screenEvent(r, sc.Name, "entfernt")
	s.screenReply(w, "")
}
