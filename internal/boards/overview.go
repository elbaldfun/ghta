package boards

import (
	"slices"
	"sort"
	"strings"

	"github.com/elbaldfun/ghta/internal/taxonomy"
)

// ---- category overview ---------------------------------------------------------

// The category overview is the panel behind the list pages' "all N
// categories" chip: every top-level domain and every shelf group, each with
// its count and the three entries that gained the most stars this week.
const (
	OverviewKey = "overview"
	OverviewTop = 3
)

// OverviewHiddenTypes are the forms the overview's picks leave out: the
// lists the "hide lists and tutorials" switch hides by default. Counts keep
// them, as /v1/categories does.
var OverviewHiddenTypes = []string{"awesome", "interview", "tutorial"}

// Overview is the whole board: GitHub domains and app shelf groups.
type Overview struct {
	Domains []OverviewCell `bson:"domains" json:"domains"`
	Shelves []OverviewCell `bson:"shelves" json:"shelves"`
}

// OverviewCell is one category. Key is a top-level domain path ("web") or a
// shelf group ("selfhosted", "dev"), as the page URLs spell them. Count is
// the taxonomy's count for a domain (what /v1/categories says) and the
// listed apps for a shelf group (the sum of /v1/facets/shelf).
type OverviewCell struct {
	Key    string         `bson:"key" json:"key"`
	Name   string         `bson:"name" json:"name"`
	NameEn string         `bson:"nameEn,omitempty" json:"nameEn,omitempty"`
	Count  int            `bson:"count" json:"count"`
	Top    []OverviewPick `bson:"top" json:"top"`
}

// OverviewPick is one of a category's fastest risers.
type OverviewPick struct {
	ID      string `bson:"id" json:"id"` // owner/name
	Name    string `bson:"name" json:"name"`
	IconURL string `bson:"iconUrl,omitempty" json:"iconUrl,omitempty"`
	Stars   int    `bson:"stars" json:"stars"`
	D7      int    `bson:"d7" json:"d7"`
}

// Developer apps are a shelf group with no node of their own in the tree.
const (
	devGroupName   = "开发者应用"
	devGroupNameEn = "Developer Apps"
)

// Overview builds the board. Both lists come most-populated first, empty
// categories included; a pick needs a known, positive week's gain.
func (c *Corpus) Overview(tree taxonomy.Tree, apps []App) Overview {
	names := map[string]taxonomy.Node{}
	for _, n := range tree.Nodes {
		names[n.Path] = n
	}

	tops := Tops(tree)
	counts := map[string]int{}
	picks := map[string][]OverviewPick{}
	for i := range c.rows {
		r := &c.rows[i]
		in := map[string]bool{}
		for _, p := range r.Labels.Domain {
			top, _, _ := strings.Cut(p, "/")
			in[top] = true
		}
		hidden := slices.Contains(OverviewHiddenTypes, r.Labels.Type)
		for top := range in {
			counts[top]++
			if r.Growth.D7 != nil && *r.Growth.D7 >= 1 && !hidden {
				picks[top] = append(picks[top], OverviewPick{ID: r.ExternalID, Name: r.Name,
					Stars: int(r.stars()), D7: int(*r.Growth.D7)})
			}
		}
	}
	domains := make([]OverviewCell, 0, len(tops))
	for _, t := range tops {
		n := names[t]
		domains = append(domains, OverviewCell{Key: t, Name: n.Name, NameEn: n.NameEn,
			Count: counts[t], Top: headPicks(picks[t])})
	}

	var groups []string
	known := map[string]bool{} // as ShelfFacets counts: only the tree's shelves
	for _, s := range Shelves(tree) {
		known[s] = true
		if g := ShelfGroup(s); !slices.Contains(groups, g) {
			groups = append(groups, g)
		}
	}
	gCounts := map[string]int{}
	gPicks := map[string][]OverviewPick{}
	for i := range apps {
		a := &apps[i]
		if !a.Listed || !known[a.Shelf] {
			continue
		}
		gCounts[a.Group]++
		if a.d7 != nil && *a.d7 > 0 && !slices.Contains(OverviewHiddenTypes, a.Type) {
			gPicks[a.Group] = append(gPicks[a.Group], OverviewPick{ID: a.ExternalID, Name: a.Name,
				IconURL: a.IconURL, Stars: a.Stars, D7: *a.d7})
		}
	}
	shelves := make([]OverviewCell, 0, len(groups))
	for _, g := range groups {
		cell := OverviewCell{Key: g, Count: gCounts[g], Top: headPicks(gPicks[g])}
		if g == DevGroup {
			cell.Name, cell.NameEn = devGroupName, devGroupNameEn
		} else {
			n := names["apps/"+g]
			cell.Name, cell.NameEn = n.Name, n.NameEn
		}
		shelves = append(shelves, cell)
	}

	byCount := func(cells []OverviewCell) {
		sort.SliceStable(cells, func(i, j int) bool { return cells[i].Count > cells[j].Count })
	}
	byCount(domains)
	byCount(shelves)
	return Overview{Domains: domains, Shelves: shelves}
}

// headPicks orders a category's candidates by the week's gain, then stars,
// then id, and keeps the first OverviewTop.
func headPicks(rows []OverviewPick) []OverviewPick {
	sort.Slice(rows, func(i, j int) bool {
		a, b := rows[i], rows[j]
		if a.D7 != b.D7 {
			return a.D7 > b.D7
		}
		if a.Stars != b.Stars {
			return a.Stars > b.Stars
		}
		return a.ID < b.ID
	})
	if len(rows) > OverviewTop {
		rows = rows[:OverviewTop]
	}
	if rows == nil {
		rows = []OverviewPick{}
	}
	return rows
}
