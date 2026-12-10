package pipeline

import (
	"context"
	"testing"
	"time"

	"go.mongodb.org/mongo-driver/bson"

	"github.com/elbaldfun/ghta/internal/boards"
	"github.com/elbaldfun/ghta/internal/item"
	"github.com/elbaldfun/ghta/internal/source/appstore"
	"github.com/elbaldfun/ghta/internal/store"
)

func TestIOSGenres(t *testing.T) {
	st := testStore(t)
	ctx := context.Background()
	j := NewIOSGenres(st, nil)
	if _, err := j.Run(ctx); err == nil {
		t.Fatal("no snapshot and no error")
	}

	for id, genre := range map[string]string{"1": "6015", "2": "6007", "3": "6014"} {
		if _, err := st.Items().InsertOne(ctx, bson.M{"source": item.SourceIOS, "externalId": id, "app": bson.M{"genreId": genre}}); err != nil {
			t.Fatal(err)
		}
	}
	chart := func(day, country, genre string, ids ...string) {
		t.Helper()
		if err := st.WriteChart(ctx, store.ChartSnapshot{Source: item.SourceIOS, Country: country, Chart: appstore.ChartFree,
			Genre: genre, Day: day, FetchedAt: time.Now(), Entries: ids}); err != nil {
			t.Fatal(err)
		}
	}
	// The oldest day falls outside the 30 days with data (a gap of missing
	// days in between does not matter): its places do not count.
	start := time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC)
	chart(start.Format(time.DateOnly), "us", appstore.GenreAll, "1", "1", "1", "1", "1", "1", "1", "1", "1", "1")
	for i := 0; i < boards.IOSGenreDays; i++ {
		day := start.AddDate(0, 0, 10+i).Format(time.DateOnly)
		chart(day, "us", appstore.GenreAll, "2", "1", "x") // x has no item
		chart(day, "jp", appstore.GenreAll, "2")
		chart(day, "us", "6015", "1", "1", "1") // genre charts do not count
	}
	rep, err := j.Run(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if rep.Notes["days"] != boards.IOSGenreDays || rep.Notes["unknown"] != boards.IOSGenreDays || rep.Notes["places"] != 3*boards.IOSGenreDays {
		t.Fatalf("report %+v", rep)
	}
	var rows []boards.IOSGenreRow
	if _, err := st.Board(ctx, boards.IOSGenresKey, &rows); err != nil {
		t.Fatal(err)
	}
	if rows[0].ID != "6014" || rows[1].ID != "6007" || rows[2].ID != "6015" || rows[1].Share < 0.66 || rows[1].Share > 0.67 {
		t.Errorf("order %+v", rows[:3])
	}
}
