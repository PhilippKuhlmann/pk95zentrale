package core

// boardTemplates are the tiles a new dashboard can start with. They fill a TV (16:9) without
// scrolling.
var boardTemplates = map[string][]Tile{
	// everything at a glance, for the control room
	"overview": {
		{Kind: TileStatus, Show: []string{"customers", "devices", "alerts"}, X: 0, Y: 0, W: 18, H: 5},
		{Kind: TileClock, Show: []string{"date", "live"}, X: 18, Y: 0, W: 6, H: 5},
		{Kind: TileCustomers, Show: []string{"problem", "devices"}, Sort: "state", X: 0, Y: 5, W: 14, H: 19},
		{Kind: TileProblems, Show: []string{"offline", "crit", "warn"}, X: 14, Y: 5, W: 10, H: 19},
		{Kind: TileTimeline, Range: "7d", Sort: "state", X: 0, Y: 24, W: 14, H: 13},
		{Kind: TileColumn, Range: "30d", X: 14, Y: 24, W: 10, H: 13},
	},
	// one large field per customer
	"wall": {
		{Kind: TileStatus, Show: []string{"customers", "alerts"}, X: 0, Y: 0, W: 18, H: 5},
		{Kind: TileClock, Show: []string{"date", "live"}, X: 18, Y: 0, W: 6, H: 5},
		{Kind: TileCustomers, Show: []string{"problem", "devices"}, Sort: "name", Size: "l", X: 0, Y: 5, W: 24, H: 32},
	},
	// one customer in detail
	"customer": {
		{Kind: TileStatus, Show: []string{"devices", "alerts"}, X: 0, Y: 0, W: 18, H: 5},
		{Kind: TileClock, Show: []string{"date", "live"}, X: 18, Y: 0, W: 6, H: 5},
		{Kind: TileProblems, Show: []string{"offline", "crit", "warn"}, X: 0, Y: 5, W: 14, H: 14},
		{Kind: TileDonut, Measure: "devices", X: 14, Y: 5, W: 10, H: 9},
		{Kind: TileNumber, Measure: "availability", Range: "30d", X: 14, Y: 14, W: 5, H: 5},
		{Kind: TileNumber, Measure: "alerts_new", Range: "30d", X: 19, Y: 14, W: 5, H: 5},
		{Kind: TileBar, Measure: "cpu", Limit: 6, X: 0, Y: 19, W: 8, H: 12},
		{Kind: TileBar, Measure: "mem", Limit: 6, X: 8, Y: 19, W: 8, H: 12},
		{Kind: TileBar, Measure: "disk", Limit: 6, X: 16, Y: 19, W: 8, H: 12},
		{Kind: TileTimeline, Range: "7d", X: 0, Y: 31, W: 24, H: 5},
	},
}

// TemplateTiles returns the tiles of a template, nil for an unknown or empty name.
func TemplateTiles(name string) []Tile { return append([]Tile(nil), boardTemplates[name]...) }
