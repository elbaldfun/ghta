package boards

import (
	"sort"

	"github.com/elbaldfun/ghta/internal/source/appstore"
)

// The App Store genre order: the fixed order of the genre navigation on the
// store-chart pages. Games first; the other genres by their share of the
// places on the overall charts (every storefront, free, paid and grossing)
// over the last IOSGenreDays days that have snapshots, so days the job did
// not run do not shorten the window.

// IOSGenresKey is the board holding the order; it is replaced each run.
const IOSGenresKey = "ios-genres"

// IOSGenreDays is how many chart days the shares cover.
const IOSGenreDays = 30

// IOSGenreGames is the genre always first.
const IOSGenreGames = "6014"

// IOSGenreRow is one genre in navigation order.
type IOSGenreRow struct {
	ID    string `bson:"id" json:"id"`
	Slug  string `bson:"slug" json:"slug"`
	Order int    `bson:"order" json:"order"` // 1 is first
	// Share is the genre's part of the overall-chart places counted, 0–1.
	Share float64 `bson:"share" json:"share"`
}

// IOSGenres orders appstore.Genres by places, a genre id → how many
// overall-chart places its apps took. Games come first; then share, high to
// low; a tie (zero included) keeps Apple's genre order.
func IOSGenres(places map[string]int) []IOSGenreRow {
	total := 0
	for _, g := range appstore.Genres {
		total += places[g.ID]
	}
	rows := make([]IOSGenreRow, 0, len(appstore.Genres))
	for _, g := range appstore.Genres {
		r := IOSGenreRow{ID: g.ID, Slug: g.Slug}
		if total > 0 {
			r.Share = float64(places[g.ID]) / float64(total)
		}
		rows = append(rows, r)
	}
	sort.SliceStable(rows, func(i, j int) bool {
		if (rows[i].ID == IOSGenreGames) != (rows[j].ID == IOSGenreGames) {
			return rows[i].ID == IOSGenreGames
		}
		return places[rows[i].ID] > places[rows[j].ID]
	})
	for i := range rows {
		rows[i].Order = i + 1
	}
	return rows
}
