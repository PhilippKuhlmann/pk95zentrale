package core

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"time"

	"pk95zentrale/internal/model"
	"pk95zentrale/internal/store"
)

// Boards are the dashboards users build for the browser and for TVs: named pages of tiles on a
// grid, like in PK95 Monitoring. A board shows all customers, those in some folders or chosen
// ones, with their names or anonymous (anon.go).

const kindBoard = "board"

// Scopes of a board.
const (
	ScopeAll       = "all"
	ScopeFolders   = "folders"
	ScopeInstances = "instances"
)

// Kinds of a tile.
const (
	TileStatus    = "status"    // how many customers, devices and alerts are fine
	TileCustomers = "customers" // one field per customer in the colour of its state
	TileProblems  = "problems"  // what is wrong right now
	TileNumber    = "number"    // one large figure
	TileDonut     = "donut"     // shares of the states
	TileBar       = "bar"       // customers or devices compared
	TileColumn    = "column"    // new alerts over time
	TileTimeline  = "timeline"  // states of the customers over time
	TileEvents    = "events"    // what happened lately
	TileText      = "text"
	TileClock     = "clock"
)

const (
	maxBoards    = 50
	maxTiles     = 40
	maxBoardName = 80
	maxTileText  = 4000
	boardCols    = 24 // columns of the grid; a row is 24 px high
	maxTileRows  = 60
	maxBoardRow  = 5000
	maxTileLimit = 100
	eventsBack   = 24 * 3600
)

// ErrBoardChanged is returned when a board was saved by somebody else in the meantime.
var ErrBoardChanged = errors.New("Das Dashboard wurde inzwischen an anderer Stelle geändert. Bitte die Seite neu laden.")

// tileMeasures are the measures of the kinds that have one, the first is the default.
var tileMeasures = map[string][]string{
	TileNumber: {"customers_bad", "customers", "customers_ok", "offline", "devices", "devices_ok", "devices_warn", "devices_crit",
		"alerts", "alerts_crit", "alerts_warn", "alerts_new", "availability", "checks"},
	TileDonut:  {"devices", "customers", "alerts", "checks"},
	TileBar:    {"alerts", "alerts_new", "devices_bad", "devices", "availability", "cpu", "mem", "disk"},
	TileColumn: {"alerts_new"},
}

// tileShows are the parts of a tile that can be switched on and off.
var tileShows = map[string][]string{
	TileStatus:    {"customers", "devices", "alerts"},
	TileCustomers: {"bad", "problem", "devices", "seen"}, // bad = only customers with a problem
	TileProblems:  {"offline", "crit", "warn", "acked"},
	TileEvents:    {"info"},
	TileClock:     {"seconds", "date", "live"},
}

var (
	tileKinds  = []string{TileStatus, TileCustomers, TileProblems, TileNumber, TileDonut, TileBar, TileColumn, TileTimeline, TileEvents, TileText, TileClock}
	tileRanges = map[string]int64{"24h": 86400, "7d": 7 * 86400, "30d": 30 * 86400}
	tileSorts  = map[string][]string{TileCustomers: {"state", "name"}, TileTimeline: {"state", "name"}, TileBar: {"value", "value_asc", "name"}}
	tileSizes  = []string{"m", "s", "l", "xl"}
	tileAligns = []string{"left", "center", "right"}
)

// Tile is one field of a board.
type Tile struct {
	ID      string   `json:"id"`
	Title   string   `json:"title"` // "" = chosen by kind and measure
	Kind    string   `json:"kind"`
	Measure string   `json:"measure,omitempty"`
	Show    []string `json:"show"`
	Range   string   `json:"range,omitempty"` // 24h, 7d, 30d
	Sort    string   `json:"sort,omitempty"`
	Limit   int      `json:"limit,omitempty"`
	Size    string   `json:"size,omitempty"` // of the letters: s, m, l, xl
	Text    string   `json:"text,omitempty"`
	Align   string   `json:"align,omitempty"`
	// Place and size on the grid. Tiles never overlap, see settleTiles.
	X int `json:"x"`
	Y int `json:"y"`
	W int `json:"w"`
	H int `json:"h"`
}

// Board is a dashboard.
type Board struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	Scope     string   `json:"scope"`
	Folders   []string `json:"folders"`
	Instances []string `json:"instances"`
	Anonymous bool     `json:"anonymous"` // without the names of the customers
	Tiles     []Tile   `json:"tiles"`
	Rev       int      `json:"rev"` // counts the changes, see ErrBoardChanged
	Created   int64    `json:"created"`
	Updated   int64    `json:"updated"`
}

// TileItem is one entry of a tile.
type TileItem struct {
	ID      string    `json:"id,omitempty"` // instance, for links; never on an anonymous dashboard
	Name    string    `json:"name"`
	Sub     string    `json:"sub,omitempty"`
	State   string    `json:"state"`
	Value   *float64  `json:"value,omitempty"`
	Message string    `json:"message,omitempty"`
	Acked   bool      `json:"acked,omitempty"`
	Devices int       `json:"devices,omitempty"`
	Bad     int       `json:"bad,omitempty"` // devices with a problem
	Alerts  int       `json:"alerts,omitempty"`
	TS      int64     `json:"ts,omitempty"` // since, or last contact of a customer
	Bar     []Segment `json:"bar,omitempty"`
}

// Bucket is a stretch of time of a column tile.
type Bucket struct {
	TS   int64 `json:"ts"`
	Warn int   `json:"warn"`
	Crit int   `json:"crit"`
}

// TileData is what a tile shows.
type TileData struct {
	From    int64                     `json:"from,omitempty"`
	To      int64                     `json:"to,omitempty"`
	Unit    string                    `json:"unit,omitempty"`
	Value   *float64                  `json:"value,omitempty"`
	State   string                    `json:"state,omitempty"`
	Total   int                       `json:"total"` // entries before the limit
	Items   []TileItem                `json:"items,omitempty"`
	Counts  map[string]int            `json:"counts,omitempty"`
	Status  map[string]map[string]int `json:"status,omitempty"`
	Buckets []Bucket                  `json:"buckets,omitempty"`
}

// ---- storage ----

// Boards lists the dashboards by name.
func (c *Core) Boards() ([]Board, error) {
	list, err := store.List[Board](c.St, kindBoard)
	slices.SortStableFunc(list, func(a, b Board) int { return cmp.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)) })
	return list, err
}

// Board returns one dashboard.
func (c *Core) Board(id string) (Board, error) {
	list, err := c.Boards()
	if err != nil {
		return Board{}, err
	}
	if i := slices.IndexFunc(list, func(b Board) bool { return b.ID == id }); i >= 0 {
		return list[i], nil
	}
	return Board{}, store.ErrNotFound
}

// SaveBoard creates (ID "") or changes a dashboard. Field errors are keyed "name",
// "tiles.<i>.<field>".
func (c *Core) SaveBoard(b Board) (Board, map[string]string, error) {
	c.boardMu.Lock()
	defer c.boardMu.Unlock()
	list, err := c.Boards()
	if err != nil {
		return b, nil, err
	}
	errs := map[string]string{}
	now := c.Now().Unix()
	if b.ID == "" {
		if len(list) >= maxBoards {
			errs["name"] = fmt.Sprintf("Höchstens %d Dashboards.", maxBoards)
		}
		b.ID, b.Rev, b.Created = newID(), 0, now
	} else {
		i := slices.IndexFunc(list, func(x Board) bool { return x.ID == b.ID })
		if i < 0 {
			return b, nil, store.ErrNotFound
		}
		if list[i].Rev != b.Rev {
			return b, nil, ErrBoardChanged
		}
		b.Created = list[i].Created
	}
	b.Name = strings.Join(strings.Fields(b.Name), " ")
	if b.Name == "" || len([]rune(b.Name)) > maxBoardName {
		errs["name"] = fmt.Sprintf("Name mit 1 bis %d Zeichen angeben.", maxBoardName)
	}
	c.validateScope(&b, errs)
	if b.Tiles == nil {
		b.Tiles = []Tile{}
	}
	if len(b.Tiles) > maxTiles {
		errs["tiles"] = fmt.Sprintf("Höchstens %d Kacheln.", maxTiles)
		b.Tiles = b.Tiles[:maxTiles]
	}
	ids := map[string]bool{}
	for i := range b.Tiles {
		t := &b.Tiles[i]
		validateTile(t, fmt.Sprintf("tiles.%d.", i), errs)
		if t.ID == "" || len(t.ID) > 16 || ids[t.ID] {
			t.ID = newID()
		}
		ids[t.ID] = true
	}
	if len(errs) > 0 {
		return b, errs, nil
	}
	settleTiles(b.Tiles)
	b.Rev++
	b.Updated = now
	return b, nil, c.St.Put(kindBoard, b.ID, b)
}

func (c *Core) validateScope(b *Board, errs map[string]string) {
	folders, instances := b.Folders, b.Instances
	b.Folders, b.Instances = []string{}, []string{}
	switch b.Scope {
	case "", ScopeAll:
		b.Scope = ScopeAll
	case ScopeFolders:
		for _, f := range folders {
			if f = NormalizeGroup(f); f != "" && !slices.Contains(b.Folders, f) {
				b.Folders = append(b.Folders, f)
			}
		}
		if len(b.Folders) == 0 {
			errs["folders"] = "Mindestens einen Ordner wählen."
		}
	case ScopeInstances:
		for _, id := range instances {
			if _, err := c.Instance(id); err == nil && !slices.Contains(b.Instances, id) {
				b.Instances = append(b.Instances, id)
			}
		}
		if len(b.Instances) == 0 {
			errs["instances"] = "Mindestens einen Kunden wählen."
		}
	default:
		errs["scope"] = "Ungültige Auswahl."
	}
}

// DeleteBoard removes a dashboard.
func (c *Core) DeleteBoard(id string) error {
	if _, err := c.Board(id); err != nil {
		return err
	}
	return c.St.Delete(kindBoard, id)
}

// validateTile normalizes a tile and drops what does not belong to its kind; errors are keyed
// prefix+field.
func validateTile(t *Tile, prefix string, errs map[string]string) {
	oneOf := func(field, v string, allowed []string) string {
		if v == "" {
			return allowed[0]
		}
		if !slices.Contains(allowed, v) {
			errs[prefix+field] = "Ungültige Auswahl."
		}
		return v
	}
	number := func(field string, v, def, low, top int, msg string) int {
		if v == 0 {
			v = def
		}
		if v < low || v > top {
			errs[prefix+field] = msg
		}
		return v
	}
	n := Tile{ID: t.ID, Title: strings.Join(strings.Fields(t.Title), " "), Kind: oneOf("kind", t.Kind, tileKinds), Show: []string{}}
	if len([]rune(n.Title)) > maxBoardName {
		errs[prefix+"title"] = fmt.Sprintf("Höchstens %d Zeichen.", maxBoardName)
	}
	n.W = number("w", t.W, 12, 2, boardCols, "Ungültige Breite.")
	n.H = number("h", t.H, 12, 2, maxTileRows, "Ungültige Höhe.")
	n.X = number("x", t.X, 0, 0, max(0, boardCols-n.W), "Ungültige Position.")
	n.Y = number("y", t.Y, 0, 0, maxBoardRow, "Ungültige Position.")
	if m := tileMeasures[n.Kind]; m != nil {
		n.Measure = oneOf("measure", t.Measure, m)
	}
	for _, s := range tileShows[n.Kind] {
		if slices.Contains(t.Show, s) {
			n.Show = append(n.Show, s)
		}
	}
	if (n.Kind == TileStatus && len(n.Show) == 0) || (n.Kind == TileProblems && (len(n.Show) == 0 || slices.Equal(n.Show, []string{"acked"}))) {
		errs[prefix+"show"] = "Mindestens eine Angabe wählen."
	}
	if n.Kind == TileTimeline || n.Kind == TileColumn || n.Measure == "availability" || n.Measure == "alerts_new" {
		n.Range = t.Range
		if n.Range == "" {
			n.Range = "7d"
		}
		if tileRanges[n.Range] == 0 {
			errs[prefix+"range"] = "Ungültiger Zeitraum."
		}
	}
	if s := tileSorts[n.Kind]; s != nil {
		n.Sort = oneOf("sort", t.Sort, s)
	}
	if slices.Contains([]string{TileCustomers, TileProblems, TileBar, TileTimeline, TileEvents}, n.Kind) {
		def := map[string]int{TileBar: 10}[n.Kind]
		if def == 0 {
			def = maxTileLimit
		}
		n.Limit = number("limit", t.Limit, def, 1, maxTileLimit, fmt.Sprintf("Zwischen 1 und %d angeben.", maxTileLimit))
	}
	if slices.Contains([]string{TileCustomers, TileProblems, TileEvents, TileText}, n.Kind) {
		n.Size = oneOf("size", t.Size, tileSizes)
	}
	if n.Kind == TileText {
		n.Align = oneOf("align", t.Align, tileAligns)
		n.Text = strings.TrimSpace(strings.ReplaceAll(t.Text, "\r\n", "\n"))
		if n.Text == "" {
			errs[prefix+"text"] = "Text fehlt."
		} else if len([]rune(n.Text)) > maxTileText {
			errs[prefix+"text"] = fmt.Sprintf("Höchstens %d Zeichen.", maxTileText)
		}
	}
	*t = n
}

// settleTiles moves tiles down that cover one before them (by row, then column).
func settleTiles(tiles []Tile) {
	order := make([]*Tile, len(tiles))
	for i := range tiles {
		order[i] = &tiles[i]
	}
	slices.SortStableFunc(order, func(a, b *Tile) int { return cmp.Or(cmp.Compare(a.Y, b.Y), cmp.Compare(a.X, b.X)) })
	for i, t := range order {
		for again := true; again; {
			again = false
			for _, o := range order[:i] {
				if t.X < o.X+o.W && o.X < t.X+t.W && t.Y < o.Y+o.H && o.Y < t.Y+t.H {
					t.Y, again = o.Y+o.H, true
				}
			}
		}
	}
}

// ---- data ----

// customer is an instance as a board sees it.
type customer struct {
	in    model.Instance
	st    model.InstanceStatus
	name  string // or its alias
	state string
}

func (b Board) covers(in model.Instance) bool {
	switch b.Scope {
	case ScopeFolders:
		return slices.ContainsFunc(b.Folders, func(f string) bool { return in.Group == f || strings.HasPrefix(in.Group, f+"/") })
	case ScopeInstances:
		return slices.Contains(b.Instances, in.ID)
	}
	return true
}

// customers returns the enabled instances of a board, and all instances for the scrubber.
func (c *Core) customers(b Board) (mine, all []customer) {
	now := c.Now().Unix()
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, id := range c.sortedIDsLocked() {
		in, st := c.inst[id], *c.st[id]
		cu := customer{in: in, st: st, name: displayName(in, &st), state: EffectiveState(in, &st, now)}
		if b.Anonymous {
			cu.name = anonName(in)
		}
		all = append(all, cu)
		if in.Enabled && b.covers(in) {
			mine = append(mine, cu)
		}
	}
	return mine, all
}

// PublicBoard is a board as it may leave the server for a screen: on an anonymous one the
// names of customers are replaced in all texts and the chosen customers are left out.
func (c *Core) PublicBoard(b Board) Board {
	if !b.Anonymous {
		return b
	}
	_, all := c.customers(b)
	scrub := scrubber(all)
	b.Name, b.Instances, b.Folders = scrub(b.Name), []string{}, []string{}
	b.Tiles = slices.Clone(b.Tiles)
	for i := range b.Tiles {
		b.Tiles[i].Title, b.Tiles[i].Text = scrub(b.Tiles[i].Title), scrub(b.Tiles[i].Text)
	}
	return b
}

// stateRank orders customers and problems, the worst first.
var stateRank = map[string]int{model.StateOffline: 5, model.StateCrit: 4, model.StateWarn: 3, model.StateUnknown: 2, model.StateNew: 1}

func badState(s string) bool {
	return s == model.StateOffline || s == model.StateCrit || s == model.StateWarn
}

func deviceState(d model.DeviceSummary) string {
	switch {
	case !d.Enabled:
		return model.StateDisabled
	case d.Maintenance:
		return model.StateMaintenance
	}
	return normState(d.State)
}

// boardData is what the tiles of one board have in common, read once.
type boardData struct {
	c      *Core
	b      Board
	cus    []customer
	by     map[string]customer
	alerts []store.Alert // open ones of its customers
	now    int64
	anon   map[string]map[string]string // names of devices by instance, on an anonymous board
}

func (c *Core) boardData(ctx context.Context, b Board) (*boardData, error) {
	d := &boardData{c: c, b: b, by: map[string]customer{}, now: c.Now().Unix(), anon: map[string]map[string]string{}}
	d.cus, _ = c.customers(b)
	for _, cu := range d.cus {
		d.by[cu.in.ID] = cu
	}
	list, err := c.St.ActiveAlerts(ctx)
	if err != nil {
		return nil, err
	}
	for _, a := range list {
		if cu, ok := d.by[a.InstanceID]; ok && cu.state != model.StateMaintenance {
			d.alerts = append(d.alerts, a)
		}
	}
	return d, nil
}

// BoardData returns the data of all tiles by their ID.
func (c *Core) BoardData(ctx context.Context, b Board) (map[string]TileData, error) {
	d, err := c.boardData(ctx, b)
	if err != nil {
		return nil, err
	}
	out := map[string]TileData{}
	for _, t := range b.Tiles {
		if t.Kind == TileText || t.Kind == TileClock {
			continue
		}
		if out[t.ID], err = d.tile(ctx, t); err != nil {
			return nil, err
		}
	}
	return out, nil
}

// PreviewTile returns the data of an unsaved tile on a board.
func (c *Core) PreviewTile(ctx context.Context, b Board, t Tile) (TileData, map[string]string, error) {
	errs := map[string]string{}
	validateTile(&t, "", errs)
	if len(errs) > 0 || t.Kind == TileText || t.Kind == TileClock {
		return TileData{}, errs, nil
	}
	d, err := c.boardData(ctx, b)
	if err != nil {
		return TileData{}, nil, err
	}
	td, err := d.tile(ctx, t)
	return td, nil, err
}

// BoardAlarms counts what the bar of a screen shows, of the customers of its boards: unreachable
// customers and open alerts nobody has acknowledged. A customer whose state is worse than its
// alerts counts, too (a container holds new alerts back for a while): with a problem on one of the
// boards, the bar must not say that everything is fine.
func (c *Core) BoardAlarms(ctx context.Context, boards []Board) (crit, warn int, err error) {
	seen, state, worst := map[int64]bool{}, map[string]string{}, map[string]int{}
	for _, b := range boards {
		d, err := c.boardData(ctx, b)
		if err != nil {
			return 0, 0, err
		}
		for _, cu := range d.cus {
			state[cu.in.ID] = cu.state
		}
		for _, a := range d.alerts {
			if seen[a.ID] || a.AckedBy != "" {
				continue
			}
			seen[a.ID] = true
			sev := model.StateWarn
			if a.Severity == model.StateCrit {
				sev = model.StateCrit
				crit++
			} else {
				warn++
			}
			worst[a.InstanceID] = max(worst[a.InstanceID], stateRank[sev])
		}
	}
	for id, s := range state {
		switch {
		case !badState(s) || stateRank[s] <= worst[id]:
		case s == model.StateWarn:
			warn++
		default:
			crit++
		}
	}
	return crit, warn, nil
}

// link is the instance ID for links; an anonymous board has none.
func (d *boardData) link(id string) string {
	if d.b.Anonymous {
		return ""
	}
	return id
}

func (d *boardData) deviceName(cu customer, id, typ, name string) string {
	if !d.b.Anonymous {
		return name
	}
	m := d.anon[cu.in.ID]
	if m == nil && cu.st.Summary != nil {
		m = anonDevices(cu.st.Summary.Devices)
		d.anon[cu.in.ID] = m
	}
	if s := m[id]; s != "" {
		return s
	}
	return anonType(typ)
}

func (d *boardData) devices(fn func(customer, model.DeviceSummary, string)) {
	for _, cu := range d.cus {
		if cu.st.Summary == nil {
			continue
		}
		for _, dv := range cu.st.Summary.Devices {
			fn(cu, dv, deviceState(dv))
		}
	}
}

// counts returns how many customers, devices, alerts or checks are in each state.
func (d *boardData) counts(what string) map[string]int {
	n := map[string]int{}
	switch what {
	case "customers":
		for _, cu := range d.cus {
			n[cu.state]++
		}
	case "devices":
		d.devices(func(_ customer, _ model.DeviceSummary, s string) { n[s]++ })
	case "alerts":
		for _, a := range d.alerts {
			if a.AckedBy != "" {
				n["acked"]++
			} else {
				n[a.Severity]++
			}
		}
	case "checks":
		d.devices(func(_ customer, dv model.DeviceSummary, s string) {
			if s != model.StateDisabled {
				for k, v := range dv.Checks {
					n[k] += v
				}
			}
		})
	}
	return n
}

func sum(n map[string]int) int {
	t := 0
	for _, v := range n {
		t += v
	}
	return t
}

func ptr(v float64) *float64 { return &v }

func (d *boardData) tile(ctx context.Context, t Tile) (TileData, error) {
	out := TileData{To: d.now}
	if span := tileRanges[t.Range]; span > 0 {
		out.From = d.now - span
	}
	var err error
	switch t.Kind {
	case TileStatus:
		out.Status = map[string]map[string]int{}
		for _, s := range t.Show {
			out.Status[s] = d.counts(s)
		}
	case TileDonut:
		out.Counts = d.counts(t.Measure)
		out.Total = sum(out.Counts)
	case TileNumber:
		err = d.number(ctx, t, &out)
	case TileCustomers:
		d.customerItems(t, &out)
	case TileProblems:
		d.problems(t, &out)
	case TileBar:
		err = d.bars(ctx, t, &out)
	case TileColumn:
		err = d.columns(ctx, t, &out)
	case TileTimeline:
		err = d.timeline(ctx, t, &out)
	case TileEvents:
		err = d.events(ctx, t, &out)
	}
	if len(out.Items) > t.Limit && t.Limit > 0 {
		out.Items = out.Items[:t.Limit]
	}
	return out, err
}

// started returns the alerts of the board's customers that began since from.
func (d *boardData) started(ctx context.Context, from int64) ([]store.AlertStart, error) {
	list, err := d.c.St.AlertsStarted(ctx, from)
	return slices.DeleteFunc(list, func(a store.AlertStart) bool { _, ok := d.by[a.InstanceID]; return !ok }), err
}

func (d *boardData) number(ctx context.Context, t Tile, out *TileData) error {
	cu, dv, al := d.counts("customers"), d.counts("devices"), d.counts("alerts")
	set := func(n int, bad string) {
		out.Value = ptr(float64(n))
		if bad != "" {
			out.State = model.StateOK
			if n > 0 {
				out.State = bad
			}
		}
	}
	switch t.Measure {
	case "customers":
		set(len(d.cus), "")
	case "customers_ok":
		set(cu["ok"], "")
	case "customers_bad":
		bad := model.StateWarn
		if cu["offline"]+cu["crit"] > 0 {
			bad = model.StateCrit
		}
		set(cu["offline"]+cu["crit"]+cu["warn"], bad)
	case "offline":
		set(cu["offline"], model.StateCrit)
	case "devices":
		set(sum(dv)-dv["disabled"], "")
	case "devices_ok":
		set(dv["ok"], "")
	case "devices_warn":
		set(dv["warn"], model.StateWarn)
	case "devices_crit":
		set(dv["crit"], model.StateCrit)
	case "alerts":
		bad := model.StateWarn
		if al["crit"] > 0 {
			bad = model.StateCrit
		}
		set(al["crit"]+al["warn"], bad)
	case "alerts_crit":
		set(al["crit"], model.StateCrit)
	case "alerts_warn":
		set(al["warn"], model.StateWarn)
	case "alerts_new":
		list, err := d.started(ctx, out.From)
		if err != nil {
			return err
		}
		set(len(list), "")
	case "checks":
		set(sum(d.counts("checks")), "")
	case "availability":
		out.Unit = "%"
		total, n := 0.0, 0
		for _, x := range d.cus {
			a, err := d.c.availability(ctx, x.in.ID, time.Duration(tileRanges[t.Range])*time.Second)
			if err != nil {
				return err
			}
			if a >= 0 {
				total, n = total+a, n+1
			}
		}
		if n > 0 {
			out.Value = ptr(total / float64(n))
			out.State = availState(*out.Value)
		}
	}
	return nil
}

// availState colours an availability like the page of a customer.
func availState(v float64) string {
	switch {
	case v >= 99.9:
		return model.StateOK
	case v >= 99:
		return model.StateWarn
	}
	return model.StateCrit
}

func (d *boardData) customerItems(t Tile, out *TileData) {
	open := map[string]int{}
	for _, a := range d.alerts {
		if a.AckedBy == "" {
			open[a.InstanceID]++
		}
	}
	show := func(s string) bool { return slices.Contains(t.Show, s) }
	list := d.sorted(t.Sort)
	for _, cu := range list {
		if show("bad") && !badState(cu.state) {
			continue
		}
		it := TileItem{ID: d.link(cu.in.ID), Name: cu.name, State: cu.state, Alerts: open[cu.in.ID]}
		if show("seen") {
			it.TS = cu.st.LastSeen
		}
		worst := model.DeviceSummary{}
		if cu.st.Summary != nil {
			for _, dv := range cu.st.Summary.Devices {
				s := deviceState(dv)
				if s != model.StateDisabled {
					it.Devices++
				}
				if s == model.StateCrit || s == model.StateWarn {
					it.Bad++
					if worst.ID == "" || stateRank[s] > stateRank[deviceState(worst)] {
						worst = dv
					}
				}
			}
		}
		if show("problem") {
			switch {
			case cu.state == model.StateOffline:
				it.Message = "Keine Daten"
				if cu.st.LastSeen > 0 {
					it.Message += " seit " + fmtAge(d.now-cu.st.LastSeen)
				}
			case worst.ID != "" && d.b.Anonymous:
				it.Message = d.deviceName(cu, worst.ID, worst.Type, "")
			case worst.ID != "":
				it.Message = strings.TrimSuffix(worst.Name+": "+worst.Message, ": ")
			}
		}
		if !show("devices") {
			it.Devices = 0
		}
		out.Items = append(out.Items, it)
	}
	out.Total = len(out.Items)
}

// sorted returns the customers by name, or the ones with problems first.
func (d *boardData) sorted(by string) []customer {
	list := slices.Clone(d.cus)
	name := func(a, b customer) int {
		if d.b.Anonymous && a.in.Alias == "" && b.in.Alias == "" {
			return cmp.Compare(a.in.Number, b.in.Number) // the order of the real names would tell something
		}
		return cmp.Compare(strings.ToLower(a.name), strings.ToLower(b.name))
	}
	slices.SortStableFunc(list, func(a, b customer) int {
		if by == "state" {
			if x := cmp.Compare(stateRank[b.state], stateRank[a.state]); x != 0 {
				return x
			}
		}
		return name(a, b)
	})
	return list
}

func (d *boardData) problems(t Tile, out *TileData) {
	show := func(s string) bool { return slices.Contains(t.Show, s) }
	if show("offline") {
		for _, cu := range d.sorted("name") {
			if cu.state != model.StateOffline {
				continue
			}
			it := TileItem{ID: d.link(cu.in.ID), Name: cu.name, Sub: "Nicht erreichbar", State: model.StateOffline, TS: cu.st.LastSeen}
			if it.TS == 0 {
				it.TS = cu.st.Since
			}
			if !d.b.Anonymous {
				it.Message = cu.st.Error
			}
			out.Items = append(out.Items, it)
		}
	}
	for _, a := range d.alerts {
		if !show(a.Severity) || (a.AckedBy != "" && !show("acked")) {
			continue
		}
		cu := d.by[a.InstanceID]
		it := TileItem{ID: d.link(a.InstanceID), Name: cu.name, State: a.Severity, TS: a.Started, Acked: a.AckedBy != ""}
		dev, check := a.DeviceName, a.CheckName
		if d.b.Anonymous {
			dev, check = d.deviceName(cu, a.DeviceID, "", ""), anonCheck(a.CheckKey)
		} else {
			it.Message = a.Message
		}
		it.Sub = strings.TrimSuffix(dev+" · "+check, " · ")
		if d.b.Anonymous && strings.HasPrefix(dev, check) { // "USV 1 · USV"
			it.Sub = dev
		}
		out.Items = append(out.Items, it)
	}
	slices.SortStableFunc(out.Items, func(a, b TileItem) int {
		if a.Acked != b.Acked {
			if a.Acked {
				return 1
			}
			return -1
		}
		return cmp.Or(cmp.Compare(stateRank[b.State], stateRank[a.State]), cmp.Compare(b.TS, a.TS))
	})
	out.Total = len(out.Items)
}

func (d *boardData) bars(ctx context.Context, t Tile, out *TileData) error {
	add := func(it TileItem, v float64) {
		it.Value = ptr(v)
		out.Items = append(out.Items, it)
	}
	entry := func(cu customer) TileItem { return TileItem{ID: d.link(cu.in.ID), Name: cu.name} }
	switch t.Measure {
	case "cpu", "mem", "disk":
		out.Unit = "%"
		judge := d.c.loadJudge(t.Measure + ".usage")
		d.devices(func(cu customer, dv model.DeviceSummary, s string) {
			v := map[string]*float64{"cpu": dv.CPU, "mem": dv.Mem, "disk": dv.Disk}[t.Measure]
			if v == nil || math.IsNaN(*v) || s == model.StateDisabled || cu.state == model.StateOffline {
				return // the values of a silent customer are old
			}
			it := entry(cu)
			it.Name, it.Sub = d.deviceName(cu, dv.ID, dv.Type, dv.Name), cu.name
			it.State = judge(cu, dv.ID, *v)
			add(it, *v)
		})
	case "availability":
		out.Unit = "%"
		for _, cu := range d.sorted("name") {
			a, err := d.c.availability(ctx, cu.in.ID, time.Duration(tileRanges[t.Range])*time.Second)
			if err != nil {
				return err
			}
			if a >= 0 {
				it := entry(cu)
				it.State = availState(a)
				add(it, a)
			}
		}
	default:
		n, crit := map[string]int{}, map[string]bool{}
		switch t.Measure {
		case "alerts":
			for _, a := range d.alerts {
				if a.AckedBy == "" {
					n[a.InstanceID]++
					crit[a.InstanceID] = crit[a.InstanceID] || a.Severity == model.StateCrit
				}
			}
		case "alerts_new":
			list, err := d.started(ctx, out.From)
			if err != nil {
				return err
			}
			for _, a := range list {
				n[a.InstanceID]++
			}
		case "devices", "devices_bad":
			d.devices(func(cu customer, _ model.DeviceSummary, s string) {
				if t.Measure == "devices" && s != model.StateDisabled || s == model.StateWarn || s == model.StateCrit {
					n[cu.in.ID]++
					crit[cu.in.ID] = crit[cu.in.ID] || s == model.StateCrit
				}
			})
		}
		for _, cu := range d.sorted("name") {
			it, v := entry(cu), n[cu.in.ID]
			if v == 0 && t.Measure != "devices" {
				continue // a bar without length says nothing
			}
			if t.Measure == "alerts" || t.Measure == "devices_bad" {
				it.State = model.StateWarn
				if crit[cu.in.ID] {
					it.State = model.StateCrit
				}
			}
			add(it, float64(v))
		}
	}
	slices.SortStableFunc(out.Items, func(a, b TileItem) int {
		switch t.Sort {
		case "value":
			return cmp.Compare(*b.Value, *a.Value)
		case "value_asc":
			return cmp.Compare(*a.Value, *b.Value)
		}
		return 0
	})
	out.Total = len(out.Items)
	return nil
}

// columns counts the new alerts per hour (24h) or per day in the local time of the server.
func (d *boardData) columns(ctx context.Context, t Tile, out *TileData) error {
	now := time.Unix(d.now, 0)
	var starts []time.Time
	if t.Range == "24h" {
		h := now.Truncate(time.Hour)
		for i := 23; i >= 0; i-- {
			starts = append(starts, h.Add(-time.Duration(i)*time.Hour))
		}
	} else {
		for i := int(tileRanges[t.Range]/86400) - 1; i >= 0; i-- {
			starts = append(starts, time.Date(now.Year(), now.Month(), now.Day()-i, 0, 0, 0, 0, now.Location()))
		}
	}
	out.From = starts[0].Unix()
	list, err := d.started(ctx, out.From)
	if err != nil {
		return err
	}
	out.Buckets = make([]Bucket, len(starts))
	for i, s := range starts {
		out.Buckets[i].TS = s.Unix()
	}
	for _, a := range list {
		i, ok := slices.BinarySearchFunc(out.Buckets, a.Started, func(b Bucket, ts int64) int { return cmp.Compare(b.TS, ts) })
		if !ok {
			i--
		}
		if i < 0 {
			continue
		}
		if a.Severity == model.StateCrit {
			out.Buckets[i].Crit++
		} else {
			out.Buckets[i].Warn++
		}
	}
	out.Total = len(list)
	return nil
}

func (d *boardData) timeline(ctx context.Context, t Tile, out *TileData) error {
	list := d.sorted(t.Sort)
	out.Total = len(list)
	for _, cu := range list[:min(len(list), t.Limit)] {
		segs, err := d.c.Timeline(ctx, cu.in.ID, out.From)
		if err != nil {
			return err
		}
		it := TileItem{ID: d.link(cu.in.ID), Name: cu.name, State: cu.state, Bar: segs}
		if a := Availability(segs); a >= 0 {
			it.Value = ptr(a)
		}
		out.Items = append(out.Items, it)
	}
	return nil
}

func (d *boardData) events(ctx context.Context, t Tile, out *TileData) error {
	list, err := d.c.St.Events(ctx, store.EventQuery{Limit: 1000})
	if err != nil {
		return err
	}
	for _, e := range list {
		cu, ok := d.by[e.InstanceID]
		if e.TS < d.now-eventsBack {
			break
		}
		back := strings.HasPrefix(e.Title, "Wieder OK: ") || reachTitles[e.Title] == titleBack
		if !ok || (e.Severity == "info" && !back && !slices.Contains(t.Show, "info")) {
			continue
		}
		it := TileItem{ID: d.link(e.InstanceID), Name: cu.name, Sub: e.Title, Message: e.Body, TS: e.TS, State: map[string]string{"critical": "crit", "warning": "warn"}[e.Severity]}
		if back {
			it.State = model.StateOK
		}
		if d.b.Anonymous {
			if it.Sub, ok = anonEvent(e); !ok {
				continue
			}
			it.Message = ""
		}
		out.Items = append(out.Items, it)
	}
	out.Total = len(out.Items)
	return nil
}
