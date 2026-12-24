package metrics

import (
	"context"
	"encoding/json"
	"maps"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"pk95zentrale/internal/model"
)

const now = int64(1_800_000_000)

func open1(t *testing.T) *DB {
	t.Helper()
	m, err := Open(filepath.Join(t.TempDir(), DBFile))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { m.Close() })
	return m
}

func dev(id, parent string, vals ...model.Value) model.DeviceDetail {
	return model.DeviceDetail{ID: id, Parent: parent, Name: "srv", Type: "agent",
		Checks: []model.CheckDetail{{Key: "cpu", Name: "CPU", State: "ok", Values: vals}}}
}

func cpu(v float64, ts int64) model.Value {
	return model.Value{Name: "cpu.usage", Unit: "%", Value: v, Time: ts}
}

func TestWriteAndQuery(t *testing.T) {
	m := open1(t)
	write := func(at int64, devs ...model.DeviceDetail) {
		t.Helper()
		if err := m.Write("a", at, devs); err != nil {
			t.Fatal(err)
		}
	}
	for i := int64(0); i < 24; i++ {
		ts := now - 2*hour + i*300
		write(ts, dev("d1", "", cpu(float64(i), ts)))
		write(ts+60, dev("d1", "", cpu(float64(i), ts))) // the same measurement sent again
	}
	write(now, dev("d1", "", cpu(50, now), cpu(1, now+2*hour), cpu(1, now-4*day)),
		dev("kid", "d1", cpu(7, now)), dev("other", "", cpu(8, now)))
	if err := m.Write("b", now, []model.DeviceDetail{dev("d1", "", cpu(99, now))}); err != nil {
		t.Fatal(err)
	}

	parts, ts, err := m.Device("a", "d1")
	if err != nil || ts != now || len(parts) != 2 || parts[0].ID != "d1" || parts[1].ID != "kid" {
		t.Fatalf("device: %+v %d %v", parts, ts, err)
	}
	list, err := m.SeriesList("a", now, "d1", "kid")
	if err != nil || len(list) != 2 || list[0].Last != 50 || list[0].Unit != "%" || list[0].CheckKey != "cpu" {
		t.Fatalf("series: %+v %v", list, err)
	}
	foreign, _ := m.SeriesList("b", now, "d1")
	h, err := m.Query("a", []int64{list[0].ID, foreign[0].ID}, now-3*hour, now, now)
	if err != nil || len(h) != 1 || len(h[0].Points) != 25 {
		t.Fatalf("raw: %+v %v", h, err)
	}
	if p := h[0].Points[24]; p.Avg != 50 || h[0].Step < 250 || h[0].Step > 350 {
		t.Fatalf("last %+v, step %d", p, h[0].Step)
	}
	// a week comes from the values per hour: every measurement counts once
	h, err = m.Query("a", []int64{list[0].ID}, now-7*day, now, now)
	if err != nil || len(h) != 1 {
		t.Fatal(h, err)
	}
	lo, hi := math.Inf(1), math.Inf(-1)
	for _, p := range h[0].Points {
		lo, hi = min(lo, p.Min), max(hi, p.Max)
	}
	if lo != 0 || hi != 50 || h[0].Step != hour {
		t.Fatalf("hours: %+v", h[0])
	}
	var cnt int
	if err := m.db.QueryRow("SELECT SUM(cnt) FROM rollups WHERE res = ? AND series = ?", day, list[0].ID).Scan(&cnt); err != nil || cnt != 25 {
		t.Fatalf("%d values per day, %v", cnt, err)
	}
	if h, err = m.Query("a", []int64{list[0].ID}, now-300*day, now, now); err != nil || len(h) != 1 || h[0].Step != day || len(h[0].Points) == 0 {
		t.Fatalf("year: %+v %v", h, err)
	}
	if b, err := json.Marshal(Point{TS: 5, Avg: 1.5, Min: 1e30, Max: -2}); err != nil || string(b) != "[5,1.5,1e+30,-2]" {
		t.Fatalf("point %s %v", b, err)
	}
}

func TestPrune(t *testing.T) {
	m := open1(t)
	count := func(q string) (n int) {
		t.Helper()
		if err := m.db.QueryRow("SELECT COUNT(*) FROM " + q).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	past := func(ts int64) []model.DeviceDetail {
		return []model.DeviceDetail{dev("d1", "", cpu(float64(ts%100), ts))}
	}
	for _, id := range []string{"a", "gone"} {
		if err := m.Write(id, now, past(now)); err != nil {
			t.Fatal(err)
		}
		if err := m.Backfill(context.Background(), id, now, 30, past); err != nil {
			t.Fatal(err)
		}
	}
	n := count("samples")
	if err := m.Backfill(context.Background(), "a", now, 30, past); err != nil || count("samples") != n || n < 2*275 {
		t.Fatalf("backfill twice: %d, %d, %v", n, count("samples"), err)
	}
	later := now + 100*day
	if err := m.Prune(later, []string{"a"}); err != nil {
		t.Fatal(err)
	}
	if count("samples") != 0 || count("rollups WHERE res = 3600") != 0 || count("rollups") < 30 || count("series") != 1 || count("devices") != 1 {
		t.Fatalf("%d samples, %d rollups, %d series, %d devices", count("samples"), count("rollups"), count("series"), count("devices"))
	}
	if err := m.Prune(now+500*day, []string{"a"}); err != nil || count("rollups") != 0 || count("series") != 0 {
		t.Fatalf("%d rollups, %d series, %v", count("rollups"), count("series"), err)
	}
}

// A broken file is put aside: the Zentrale has to start.
func TestOpenBroken(t *testing.T) {
	p := filepath.Join(t.TempDir(), DBFile)
	if err := os.WriteFile(p, []byte("this is no database, but long enough to look like a file with something in it"), 0o600); err != nil {
		t.Fatal(err)
	}
	m, err := Open(p)
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	if _, err := os.Stat(p + ".broken"); err != nil {
		t.Fatal(err)
	}
	if err := m.Write("a", now, []model.DeviceDetail{dev("d1", "", cpu(1, now))}); err != nil {
		t.Fatal(err)
	}
}

// A customer with 30 devices of 50 values each sends every five minutes: storing that must not
// take long.
func BenchmarkWrite(b *testing.B) {
	m, err := Open(filepath.Join(b.TempDir(), DBFile))
	if err != nil {
		b.Fatal(err)
	}
	defer m.Close()
	for i := 0; b.Loop(); i++ {
		ts := now + int64(i)*300
		var devs []model.DeviceDetail
		for d := range 30 {
			x := model.DeviceDetail{ID: string(rune('A' + d)), Name: "srv"}
			for v := range 50 {
				x.Checks = append(x.Checks, model.CheckDetail{Key: string(rune('A' + v)), Values: []model.Value{{Name: "m", Instance: string(rune('A' + v)), Value: float64(i + v), Time: ts}}})
			}
			devs = append(devs, x)
		}
		if err := m.Write("a", ts, devs); err != nil {
			b.Fatal(err)
		}
	}
}

func TestWebsitesOfOneDevice(t *testing.T) {
	m := open1(t)
	d := model.DeviceDetail{ID: "web"}
	for i, id := range []string{"a", "b"} {
		d.Checks = append(d.Checks, model.CheckDetail{Key: "net:" + id, Name: id, Values: []model.Value{
			{Name: "http.time", Series: id, Value: float64(i + 1), Time: now}, {Name: "forecast.days", Value: 3}}})
	}
	if err := m.Write("a", now, []model.DeviceDetail{d}); err != nil {
		t.Fatal(err)
	}
	list, err := m.SeriesList("a", now, "web")
	if err != nil || len(list) != 2 || list[0].CheckKey != "net:a" || list[0].Last != 1 || list[1].CheckKey != "net:b" || list[1].Last != 2 {
		t.Fatalf("%+v %v", list, err)
	}
}

func TestLimits(t *testing.T) {
	m := open1(t)
	long := strings.Repeat("ä", 200) // the most a container sends, twice as many bytes
	over := strings.Repeat("x", 300)
	val := func(name, inst, series, unit string, v float64) model.Value {
		return model.Value{Name: name, Instance: inst, Series: series, Unit: unit, Value: v, Time: now}
	}
	d := dev("d", "", val("a.b", long, "", "%", 1), val("a.b", over, "", "", 2), val("a.b", "x", over, "", 3), val(over, "", "", "", 4), val("c.d", "", "", over, 5),
		val("big", "", "", "", 1e300), val("large", "", "", "", 1e29))
	d.Checks = append(d.Checks, model.CheckDetail{Key: over, Values: []model.Value{val("e.f", "", "", "", 6)}},
		model.CheckDetail{Key: long, Values: []model.Value{val("g.h", "", "", "", 7)}})
	// one push has one value per series, whatever times it claims
	for i := range int64(50) {
		d.Checks[0].Values = append(d.Checks[0].Values, cpu(float64(i), now-3000+i*60))
	}
	if err := m.Write("a", now, []model.DeviceDetail{d}); err != nil {
		t.Fatal(err)
	}
	list, err := m.SeriesList("a", now, "d")
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]float64{}
	for _, s := range list {
		got[s.Name] = s.Last
	}
	if want := map[string]float64{"a.b": 1, "g.h": 7, "large": 1e29, "cpu.usage": 0}; !maps.Equal(got, want) {
		t.Errorf("stored: %v", got)
	}
	var n int
	if err := m.db.QueryRow("SELECT COUNT(*) FROM samples").Scan(&n); err != nil || n != 4 {
		t.Errorf("%d samples, %v", n, err)
	}
}

// Nobody but the owner may read the values, whatever the umask: not on the first start, and not
// after an older version left the files readable for all.
func TestFilesArePrivate(t *testing.T) {
	path := filepath.Join(t.TempDir(), DBFile)
	check := func(when string) {
		t.Helper()
		for _, p := range []string{path, path + "-wal", path + "-shm"} {
			fi, err := os.Stat(p)
			if err != nil {
				t.Fatal(err)
			}
			if fi.Mode().Perm() != 0o600 {
				t.Errorf("%s: %s has %v", when, filepath.Base(p), fi.Mode().Perm())
			}
		}
	}
	m, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	check("first start")
	for _, p := range []string{path, path + "-wal", path + "-shm"} {
		if err := os.Chmod(p, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	again, err := Open(path) // the first one stays open, as closing it would remove -wal and -shm
	if err != nil {
		t.Fatal(err)
	}
	check("next start")
	again.Close()
	m.Close()
}
