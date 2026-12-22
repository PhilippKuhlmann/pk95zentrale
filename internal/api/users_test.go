package api

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"pk95zentrale/internal/model"
	"pk95zentrale/internal/store"
)

const testPass = "a-long-password"

// signInAs creates an account with the role and signs in.
func signInAs(t *testing.T, s *Server, name, role string) map[string]string {
	t.Helper()
	h, _ := hashPassword(testPass)
	if _, err := s.C.St.CreateUserRole(name, h, role); err != nil {
		t.Fatal(err)
	}
	return signInAgain(t, s, name)
}

func signInAgain(t *testing.T, s *Server, name string) map[string]string {
	t.Helper()
	w := loginFrom(s, "192.0.2.1", name, testPass)
	if w.Code != http.StatusOK {
		t.Fatalf("login %s: %d %s", name, w.Code, w.Body)
	}
	return cookieOf(w)
}

// TestRouteRoles: every route of the web UI refuses the roles below the one it needs, and needs
// an administrator unless routeRole says otherwise.
func TestRouteRoles(t *testing.T) {
	s, _ := signInServer(t, Options{})
	sess := map[string]map[string]string{}
	for role := range roleRank {
		sess[role] = signInAs(t, s, "u-"+role, role)
	}
	const added = "GET /api/brand-new" // a route nobody thought of in routeRole
	pass := func(w http.ResponseWriter, r *http.Request) { ok(w) }
	s.mux.Handle(added, s.auth(added, pass))
	known, list := map[string]bool{}, []string{added}
	for _, rt := range s.routeList {
		if rt.access == "session" {
			list = append(list, rt.pattern)
			known[rt.pattern] = true
		}
	}
	refused := 0
	for _, p := range list {
		need := routeRole[p]
		if need == "" {
			need = store.RoleAdmin
		}
		method, path, _ := strings.Cut(p, " ")
		path = strings.NewReplacer("{id}", "x1", "{dev}", "y", "{name}", "z").Replace(path)
		for role, rank := range roleRank {
			if rank < roleRank[need] {
				refused++
				if w := from(s, "192.0.2.1", method, path, "{}", sess[role]); w.Code != http.StatusForbidden {
					t.Errorf("%s as %s: %d, needs %s", p, role, w.Code, need)
				}
				continue
			}
			// whether a role gets through is asked with another handler behind auth
			r := httptest.NewRequest(method, path, strings.NewReader("{}"))
			r.Header.Set("X-PK95", "1")
			r.Header.Set("Cookie", sess[role]["Cookie"])
			w := httptest.NewRecorder()
			if s.auth(p, pass).ServeHTTP(w, r); w.Code != http.StatusOK {
				t.Errorf("%s as %s: %d", p, role, w.Code)
			}
		}
		own := strings.Contains(p, "/api/account/") || strings.Contains(p, "/api/passkeys")
		if need == store.RoleViewer && method != "GET" && !own {
			t.Errorf("%s changes something but is open to viewers", p)
		}
	}
	if refused < 50 {
		t.Errorf("only %d refused", refused)
	}
	for p := range routeRole {
		if !known[p] {
			t.Errorf("routeRole lists the unknown route %q", p)
		}
	}
	if allowed(store.User{}, "GET /api/overview") || allowed(store.User{Role: "other"}, "GET /api/overview") {
		t.Error("an unknown role may read")
	}
}

// TestViewerSeesNoSecrets: how a customer is reached is there for viewers, the tokens are not.
func TestViewerSeesNoSecrets(t *testing.T) {
	s, c := signInServer(t, Options{})
	pull, _, errs, err := c.SaveInstance(model.Instance{Name: "Kunde A", Mode: model.ModePull, Enabled: true, URL: "https://a.example", APIToken: "pk95_sehr-geheim"})
	if err != nil || len(errs) > 0 {
		t.Fatal(err, errs)
	}
	push, token, _, err := c.SaveInstance(model.Instance{Name: "Kunde B", Mode: model.ModePush, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	sess := signInAs(t, s, "leser", store.RoleViewer)
	for _, p := range []string{"/api/overview", "/api/instances", "/api/instances/" + pull.ID, "/api/instances/" + push.ID, "/api/thresholds",
		"/api/devices", "/api/alerts", "/api/events", "/api/dashboards"} {
		w := from(s, "192.0.2.1", "GET", p, "", sess)
		if w.Code != http.StatusOK {
			t.Errorf("%s: %d %s", p, w.Code, w.Body)
		}
		for _, x := range []string{"sehr-geheim", token, push.TokenHash} {
			if strings.Contains(w.Body.String(), x) {
				t.Errorf("%s shows a secret to a viewer", p)
			}
		}
	}
	if w := from(s, "192.0.2.1", "GET", "/api/session", "", sess); !strings.Contains(w.Body.String(), `"role":"viewer"`) {
		t.Errorf("session: %s", w.Body)
	}
}

// TestUsersAPI: accounts are created, changed and deleted, changed ones are signed out.
func TestUsersAPI(t *testing.T) {
	s, c := signInServer(t, Options{})
	admin := signIn(t, s)
	as := func(sess map[string]string, method, path, body string) *httptest.ResponseRecorder {
		return from(s, "192.0.2.1", method, path, body, sess)
	}
	want := func(w *httptest.ResponseRecorder, code int, text string) {
		t.Helper()
		if w.Code != code || !strings.Contains(w.Body.String(), text) {
			t.Errorf("%d %s, want %d %q", w.Code, w.Body, code, text)
		}
	}
	add := func(name, role string) int64 {
		t.Helper()
		want(as(admin, "POST", "/api/users", fmt.Sprintf(`{"username":%q,"password":%q,"role":%q}`, name, testPass, role)), 200, name)
		u, err := c.St.UserByName(name)
		if err != nil || u.Role != role {
			t.Fatalf("%s: %+v %v", name, u, err)
		}
		return u.ID
	}
	path := func(id int64, rest string) string { return fmt.Sprintf("/api/users/%d%s", id, rest) }

	id := add("m.muster", store.RoleOperator)
	want(as(admin, "POST", "/api/users", `{"username":"M.Muster","password":"`+testPass+`","role":"viewer"}`), 422, "gibt es schon")
	want(as(admin, "POST", "/api/users", `{"username":"a b","password":"short","role":"root"}`), 422, "Rolle wählen")

	// an operator edits dashboards, but neither customers nor accounts
	op := signInAgain(t, s, "m.muster")
	want(as(op, "POST", "/api/dashboards", `{"name":"Flur","template":"overview"}`), 200, "Flur")
	want(as(op, "POST", "/api/instances", `{"name":"x","mode":"push"}`), 403, "Administrator")
	want(as(op, "PUT", path(id, ""), `{"role":"admin"}`), 403, "Administrator")

	// the same role again keeps the session, another one ends it
	want(as(admin, "PUT", path(id, ""), `{"role":"operator"}`), 200, "")
	want(as(op, "GET", "/api/overview", ""), 200, "")
	want(as(admin, "PUT", path(id, ""), `{"role":"viewer"}`), 200, `"viewer"`)
	want(as(op, "GET", "/api/overview", ""), 401, "")
	op = signInAgain(t, s, "m.muster")
	want(as(op, "POST", "/api/dashboards", `{"name":"x"}`), 403, "Bediener")

	// own password: every role; the other session of the account ends
	other := signInAgain(t, s, "m.muster")
	want(as(op, "POST", "/api/account/password", `{"old":"`+testPass+`","new":"another-password"}`), 200, "")
	want(as(other, "GET", "/api/overview", ""), 401, "")
	want(as(op, "GET", "/api/overview", ""), 200, "")

	// reset by an administrator
	want(as(admin, "POST", path(id, "/password"), `{"password":"short"}`), 422, "password")
	want(as(admin, "POST", path(id, "/password"), `{"password":"`+testPass+`"}`), 200, "")
	want(as(op, "GET", "/api/overview", ""), 401, "")
	op = signInAgain(t, s, "m.muster")
	want(as(admin, "DELETE", path(id, "/passkeys"), ""), 200, "")
	want(as(op, "GET", "/api/overview", ""), 401, "")

	// the own account only through another administrator
	me, _ := c.St.UserByName("admin")
	for _, x := range [][3]string{{"PUT", path(me.ID, ""), `{"role":"viewer"}`}, {"DELETE", path(me.ID, ""), ""}, {"POST", path(me.ID, "/password"), `{"password":"` + testPass + `"}`}} {
		want(as(admin, x[0], x[1], x[2]), 409, "eigenes Konto")
	}
	add("chef", store.RoleAdmin)
	second := signInAgain(t, s, "chef")
	want(as(second, "DELETE", path(me.ID, ""), ""), 200, "")
	want(as(admin, "GET", "/api/overview", ""), 401, "")
	want(as(second, "DELETE", path(id, ""), ""), 200, "")
	want(as(second, "DELETE", path(id, ""), ""), 404, "")
	want(as(second, "GET", "/api/events", ""), 200, "Geändert von chef")
}
