package api

import (
	"context"
	"net/http"
	"testing"
	"time"

	"go.mongodb.org/mongo-driver/bson"

	"github.com/elbaldfun/ghta/internal/boards"
	"github.com/elbaldfun/ghta/internal/item"
)

func TestDeveloperPage(t *testing.T) {
	st := testStore(t)
	ctx := context.Background()
	r := router(st)
	if w := get(t, r, "/v1/developers/al", nil, nil); w.Code != http.StatusNotFound {
		t.Fatalf("unknown login = %d; want 404", w.Code)
	}
	for _, bad := range []string{"/v1/developers/-al", "/v1/developers/al?domain=AI%2F"} {
		if w := get(t, r, bad, nil, nil); w.Code != http.StatusBadRequest {
			t.Fatalf("%s = %d; want 400", bad, w.Code)
		}
	}

	if _, err := st.Developers().InsertOne(ctx, bson.M{"login": "al", "type": "User", "name": "Al",
		"twitterUsername": "al_x", "followers": 9}); err != nil {
		t.Fatal(err)
	}
	at := time.Date(2026, 12, 10, 4, 0, 0, 0, time.UTC)
	hot := &boards.DevRepo{ID: "al/b", Name: "b", TaglineZh: "工具"}
	must(t, st.PutBoard(ctx, boards.DevelopersKey(boards.DevRising, "ai"),
		[]boards.Developer{{Login: "zz"}, {Login: "al", Growth7: 70, HotRepo: hot, Spark: []int{1, 2}}}, at))
	must(t, st.PutBoard(ctx, boards.DevelopersKey(boards.DevMerit, "ai"),
		[]boards.Developer{{Login: "al", Growth7: 70, RepoCount: 3, HotRepo: hot}}, at))

	day := func(d int) time.Time { return time.Date(2026, 12, d, 0, 0, 0, 0, time.UTC) }
	for i, rel := range []struct {
		id  string
		tag string
		at  time.Time
	}{{"al/a", "v1", day(1)}, {"al/b", "v2", day(5)}, {"al/c", "v3", day(3)}, {"al/d", "v4", day(4)}, {"alx/e", "v9", day(9)}} {
		it := item.Item{Source: item.SourceGitHub, ExternalID: rel.id, Name: rel.id[3:],
			Gh: &item.GitHub{Owner: "al", LatestRelease: &item.ReleaseRef{Tag: rel.tag, PublishedAt: rel.at}}}
		if i == 3 {
			it.Stale = true
		}
		if _, err := st.Items().InsertOne(ctx, it); err != nil {
			t.Fatal(err)
		}
	}

	var got struct {
		Data DeveloperPage `json:"data"`
	}
	if w := get(t, r, "/v1/developers/al?domain=ai", nil, &got); w.Code != http.StatusOK {
		t.Fatalf("al = %d", w.Code)
	}
	d := got.Data
	if d.Name != "Al" || d.GitHubURL != "https://github.com/al" || d.XURL != "https://x.com/al_x" || d.Domain != "ai" ||
		!d.ComputedAt.Equal(at) {
		t.Fatalf("profile = %+v", d)
	}
	if d.Ranks.Rising == nil || *d.Ranks.Rising != 2 || d.Ranks.Merit == nil || *d.Ranks.Merit != 1 {
		t.Fatalf("ranks = %+v", d.Ranks)
	}
	if d.Row == nil || d.Row.RepoCount != 3 || d.Row.HotRepo.TaglineZh != "工具" {
		t.Fatalf("row = %+v", d.Row)
	}
	// Newest first, the stale repo and another owner's prefix-alike left out.
	if len(d.Releases) != 3 || d.Releases[0].Tag != "v2" || d.Releases[1].Tag != "v3" || d.Releases[2].Tag != "v1" {
		t.Fatalf("releases = %+v", d.Releases)
	}

	// Off the boards of a domain: ranks and row are null, the profile stands.
	got.Data = DeveloperPage{}
	if w := get(t, r, "/v1/developers/al", nil, &got); w.Code != http.StatusOK ||
		got.Data.Ranks.Rising != nil || got.Data.Ranks.Merit != nil || got.Data.Row != nil || got.Data.Domain != "all" {
		t.Fatalf("all = %d %+v", w.Code, got.Data)
	}
}
