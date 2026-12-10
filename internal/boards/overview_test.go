package boards

import (
	"testing"

	"github.com/elbaldfun/ghta/internal/item"
	"github.com/elbaldfun/ghta/internal/taxonomy"
)

func weekly(r Row, d7 float64, form string) Row {
	r.Growth.D7 = f(d7)
	r.Labels.Type = form
	return r
}

func TestOverview(t *testing.T) {
	ovTree := taxonomy.Tree{Nodes: []taxonomy.Node{
		{Path: "ai", Name: "模型与机器学习", NameEn: "Models & ML"}, {Path: "ai/vision"},
		{Path: "web", Name: "Web 开发"}, {Path: "web/frontend"},
		{Path: "gamedev", Name: "游戏开发"}, {Path: "gamedev/engines"},
		{Path: "devtools", Name: "开发者工具"}, {Path: "devtools/terminal"},
		{Path: "apps", Name: "开源应用"},
		{Path: "apps/media", Name: "影音播放", NameEn: "Media Players"}, {Path: "apps/media/player"},
		{Path: "apps/games", Name: "游戏"}, {Path: "apps/games/emulators"},
	}}
	c := corpus(
		weekly(repo("o/a", "o", 100, 0, []string{"ai/vision", "web/frontend"}), 50, "library"),
		weekly(repo("o/b", "o", 900, 0, []string{"ai/vision"}), 50, "library"), // ties on d7: more stars first
		weekly(repo("o/c", "o", 10, 0, []string{"ai/vision"}), 80, "cli"),
		weekly(repo("o/d", "o", 10, 0, []string{"ai/vision"}), 1, "app"), // fourth: cut
		weekly(repo("o/list", "o", 9e5, 0, []string{"ai/vision"}), 9e4, "awesome"),
		weekly(repo("o/flat", "o", 9e5, 0, []string{"ai/vision"}), 0, ""),
		repo("o/young", "o", 9e5, 0, []string{"web/frontend"}), // no week yet
	)

	app := func(id, shelf string, d7 float64, listed bool) App {
		a, _ := NewApp(AppSource{ExternalID: id, Name: id, Metrics: map[string]float64{"stars": 1},
			Growth: item.Growth{D7: f(d7)}, Labels: item.Labels{Type: "app", Shelf: shelf}})
		a.Listed = listed
		return a
	}
	apps := []App{
		app("m/one", "media/player", 5, true), app("m/two", "media/player", 9, true),
		app("t/term", "devtools/terminal", 3, true),
		app("m/hidden", "media/player", 99, false), // an alternatives-only row
		app("m/gone", "media/old-leaf", 99, true),  // a shelf no longer in the tree
	}

	ov := c.Overview(ovTree, apps)

	got := map[string]OverviewCell{}
	var order []string
	for _, d := range ov.Domains {
		got[d.Key] = d
		order = append(order, d.Key)
	}
	if len(order) != 5 || order[0] != "ai" || order[1] != "web" {
		t.Fatalf("domain order = %v; want most-populated first, empty ones kept", order)
	}
	ai := got["ai"]
	if ai.Count != 6 || ai.Name != "模型与机器学习" || ai.NameEn != "Models & ML" {
		t.Fatalf("ai = %+v; the count keeps lists and flat rows", ai)
	}
	if len(ai.Top) != 3 || ai.Top[0].ID != "o/c" || ai.Top[1].ID != "o/b" || ai.Top[2].ID != "o/a" {
		t.Fatalf("ai top = %+v; want by d7, then stars, lists left out", ai.Top)
	}
	if w := got["web"]; w.Count != 2 || len(w.Top) != 1 || w.Top[0].ID != "o/a" {
		t.Fatalf("web = %+v", w)
	}
	if g := got["gamedev"]; g.Count != 0 || g.Top == nil || len(g.Top) != 0 {
		t.Fatalf("gamedev = %+v; want empty, with a non-nil top", g)
	}

	shelves := map[string]OverviewCell{}
	for _, s := range ov.Shelves {
		shelves[s.Key] = s
	}
	if len(ov.Shelves) != 3 || ov.Shelves[0].Key != "media" {
		t.Fatalf("shelves = %+v", ov.Shelves)
	}
	if m := shelves["media"]; m.Count != 2 || m.Name != "影音播放" || len(m.Top) != 2 || m.Top[0].ID != "m/two" {
		t.Fatalf("media = %+v; unlisted rows neither count nor pick", m)
	}
	if d := shelves[DevGroup]; d.Count != 1 || d.Name != devGroupName {
		t.Fatalf("dev = %+v", d)
	}
	if g, ok := shelves["games"]; !ok || g.Count != 0 {
		t.Fatalf("games = %+v; want empty kept", g)
	}
}
