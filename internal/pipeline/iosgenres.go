package pipeline

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/elbaldfun/ghta/internal/boards"
	"github.com/elbaldfun/ghta/internal/item"
	"github.com/elbaldfun/ghta/internal/source/appstore"
	"github.com/elbaldfun/ghta/internal/store"
	"github.com/elbaldfun/ghta/internal/worker"
)

// IOSGenres writes the App Store genre order (boards.IOSGenres) the genre
// navigation reads. It runs after the ios job; it reads only chart
// snapshots and the apps' genres, a few hundred documents.
type IOSGenres struct {
	st  *store.Store
	log *slog.Logger
	now func() time.Time
}

func NewIOSGenres(st *store.Store, log *slog.Logger) *IOSGenres {
	if log == nil {
		log = slog.Default()
	}
	return &IOSGenres{st: st, log: log, now: time.Now}
}

func (*IOSGenres) Name() string { return "ios-genres" }

func (j *IOSGenres) Run(ctx context.Context) (rep worker.Report, err error) {
	days, err := j.st.ChartDays(ctx, item.SourceIOS, appstore.GenreAll, boards.IOSGenreDays)
	if err != nil {
		return rep, err
	}
	if len(days) == 0 {
		// Keep whatever order is stored; the api falls back to games first
		// then Apple's order when there is none.
		return rep, fmt.Errorf("ios-genres: no overall chart snapshot yet")
	}
	places, unknown, err := j.st.GenrePlaces(ctx, item.SourceIOS, appstore.GenreAll, days)
	if err != nil {
		return rep, err
	}
	rows := boards.IOSGenres(places)
	if err := j.st.PutBoard(ctx, boards.IOSGenresKey, rows, j.now()); err != nil {
		return rep, err
	}
	counted := 0
	for _, n := range places {
		counted += n
	}
	rep.Processed = len(rows)
	rep.Note("days", len(days))
	rep.Note("from", days[len(days)-1])
	rep.Note("to", days[0])
	rep.Note("places", counted)
	rep.Note("unknown", unknown)
	return rep, nil
}
