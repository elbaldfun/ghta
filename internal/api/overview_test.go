package api

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/elbaldfun/ghta/internal/boards"
)

func TestOverview(t *testing.T) {
	st := testStore(t)
	r := router(st)
	if w := get(t, r, "/v1/overview", nil, nil); w.Code != http.StatusNotFound {
		t.Fatalf("before the first run = %d; want 404", w.Code)
	}
	at := time.Date(2026, 12, 10, 4, 0, 0, 0, time.UTC)
	must(t, st.PutBoard(context.Background(), boards.OverviewKey, boards.Overview{
		Domains: []boards.OverviewCell{{Key: "web", Name: "Web 开发", Count: 2,
			Top: []boards.OverviewPick{{ID: "o/a", Name: "a", Stars: 10, D7: 5}}}},
		Shelves: []boards.OverviewCell{{Key: "dev", Name: "开发者应用", Count: 0, Top: []boards.OverviewPick{}}},
	}, at))
	var got struct {
		Data       boards.Overview `json:"data"`
		ComputedAt time.Time       `json:"computedAt"`
	}
	if w := get(t, r, "/v1/overview", nil, &got); w.Code != http.StatusOK {
		t.Fatalf("overview = %d", w.Code)
	}
	if len(got.Data.Domains) != 1 || got.Data.Domains[0].Top[0].D7 != 5 || got.Data.Shelves[0].Key != "dev" || !got.ComputedAt.Equal(at) {
		t.Fatalf("overview = %+v", got)
	}
}
