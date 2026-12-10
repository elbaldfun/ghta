package boards

import (
	"math"
	"testing"

	"github.com/elbaldfun/ghta/internal/source/appstore"
)

func TestIOSGenres(t *testing.T) {
	// Games first though it has the fewest places; then share; a tie keeps
	// Apple's order (books 6018 before business 6000); an unknown genre is
	// left out of the shares.
	rows := IOSGenres(map[string]int{"6014": 1, "6007": 5, "6015": 9, "6018": 2, "6000": 2, "6025": 100})
	if len(rows) != len(appstore.Genres) {
		t.Fatalf("%d rows", len(rows))
	}
	want := []string{"6014", "6015", "6007", "6018", "6000"}
	for i, id := range want {
		if rows[i].ID != id || rows[i].Order != i+1 {
			t.Fatalf("row %d = %+v, want %s", i, rows[i], id)
		}
	}
	if math.Abs(rows[1].Share-9.0/19) > 1e-9 || rows[5].Share != 0 {
		t.Errorf("shares %+v %+v", rows[1], rows[5])
	}
	sum := 0.0
	for _, r := range rows {
		sum += r.Share
	}
	if math.Abs(sum-1) > 1e-9 {
		t.Errorf("shares sum to %v", sum)
	}

	// No data: games, then Apple's order.
	rows = IOSGenres(nil)
	if rows[0].ID != "6014" || rows[1].ID != appstore.Genres[0].ID || rows[24].Order != 25 {
		t.Errorf("no data %+v", rows[:2])
	}
}
