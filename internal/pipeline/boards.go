package pipeline

import (
	"context"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo/options"

	"github.com/elbaldfun/ghta/internal/boards"
	"github.com/elbaldfun/ghta/internal/item"
	"github.com/elbaldfun/ghta/internal/source/huggingface"
	"github.com/elbaldfun/ghta/internal/store"
	"github.com/elbaldfun/ghta/internal/taxonomy"
	"github.com/elbaldfun/ghta/internal/worker"
)

// Boards materialises every ranking the api used to aggregate on request
// (internal/boards) and records the head of each ranked board for the day.
//
// Like rank, it reads the corpus once through a narrow projection and works
// in memory; a board is replaced whole, so a reader sees yesterday's or
// today's, never half of each. The app store's rows go to a collection of
// their own (store.PutApps), which the api filters.
type Boards struct {
	st     *store.Store
	tree   taxonomy.Tree
	facets []boards.Facet
	now    func() time.Time
}

// NewBoards takes the domain tree, for names and counts, and the forms in the
// order the filter chips show them.
func NewBoards(st *store.Store, tree taxonomy.Tree, facets []boards.Facet) *Boards {
	return &Boards{st: st, tree: tree, facets: facets, now: time.Now}
}

func (*Boards) Name() string { return "boards" }

func (j *Boards) Run(ctx context.Context) (worker.Report, error) {
	var rep worker.Report
	now := j.now().UTC().Truncate(time.Millisecond)
	day := item.DayOf(now)

	var corpus boards.Corpus
	if err := readAll(ctx, j.st, bson.M{"source": item.SourceGitHub, "stale": bson.M{"$ne": true}},
		boards.Projection(), &rep, corpus.Add); err != nil {
		return rep, err
	}
	var models boards.Models
	if err := readAll(ctx, j.st, bson.M{"source": item.SourceHuggingFace, "stale": bson.M{"$ne": true}},
		boards.ModelProjection(), &rep, models.Add); err != nil {
		return rep, err
	}
	var apps []boards.App
	if err := readAll(ctx, j.st, boards.AppFilter(), boards.AppProjection(), &rep, func(s boards.AppSource) {
		if a, ok := boards.NewApp(s); ok {
			a.At = now
			apps = append(apps, a)
		}
	}); err != nil {
		return rep, err
	}
	profiles, err := j.profiles(ctx)
	if err != nil {
		return rep, err
	}

	written := 0
	put := func(key string, rows any) error {
		if err := j.st.PutBoard(ctx, key, rows, now); err != nil {
			return err
		}
		written++
		return nil
	}
	// head records the leading ids of a ranked board for the day.
	head := func(key string, n int, id func(int) string) error {
		ids := make([]string, min(n, boards.HistoryHead))
		for i := range ids {
			ids[i] = id(i)
		}
		return j.st.PutBoardHead(ctx, key, day, ids, now)
	}

	groups := boards.Groups(boards.Tops(j.tree))
	devBoards := map[string][]boards.Developer{}
	for _, g := range groups {
		rising, merit := corpus.Developers(g, profiles)
		devBoards[boards.DevelopersKey(boards.DevRising, g.Key)] = rising
		devBoards[boards.DevelopersKey(boards.DevMerit, g.Key)] = merit
	}
	if err := j.fillHotRepos(ctx, devBoards, day); err != nil {
		return rep, err
	}
	for key, rows := range devBoards {
		if err := put(key, rows); err != nil {
			return rep, err
		}
		if err := head(key, len(rows), func(i int) string { return rows[i].Login }); err != nil {
			return rep, err
		}
	}
	for _, g := range groups {
		hot, popular := corpus.Topics(g)
		for sort, rows := range map[string][]boards.Topic{boards.TopicHot: hot, boards.TopicPopular: popular} {
			if err := put(boards.TopicsKey(sort, g.Key), rows); err != nil {
				return rep, err
			}
		}
	}
	for _, p := range boards.Pillars {
		hot, popular := corpus.Ecosystem(p)
		for sort, rows := range map[string][]boards.EcoItem{boards.EcoHot: hot, boards.EcoPopular: popular} {
			key := boards.EcosystemKey(p, sort)
			if err := put(key, rows); err != nil {
				return rep, err
			}
			if err := head(key, len(rows), func(i int) string { return rows[i].ExternalID }); err != nil {
				return rep, err
			}
		}
	}
	for key, rows := range map[string]any{
		boards.HeatKey:       corpus.Heat(j.tree),
		boards.CategoriesKey: corpus.Categories(j.tree),
		boards.TypeFacetsKey: corpus.TypeFacets(j.facets),
		boards.LanguagesKey:  corpus.Languages(),
		boards.StalenessKey:  corpus.Staleness(now),
	} {
		if err := put(key, rows); err != nil {
			return rep, err
		}
	}

	for _, task := range append([]string{""}, huggingface.TaskGroups...) {
		for _, sort := range boards.ModelSorts {
			if err := put(boards.ModelsKey(task, sort), models.Board(task, sort)); err != nil {
				return rep, err
			}
		}
	}

	for _, shelf := range boards.Shelves(j.tree) {
		best := boards.BestOf(apps, shelf, now)
		if err := put(boards.BestOfKey(shelf), best); err != nil {
			return rep, err
		}
		if err := put(boards.ShelfVerdictKey(shelf), boards.ShelfVerdict(best, shelf, now)); err != nil {
			return rep, err
		}
	}
	for path, v := range corpus.DomainVerdicts(j.tree, now) {
		if err := put(boards.DomainVerdictKey(path), v); err != nil {
			return rep, err
		}
	}
	if err := put(boards.ShelfFacetsKey, boards.ShelfFacets(apps, boards.Shelves(j.tree))); err != nil {
		return rep, err
	}
	if err := put(boards.OverviewKey, corpus.Overview(j.tree, apps)); err != nil {
		return rep, err
	}
	if err := put(boards.AltTargetsKey, boards.AltTargets(apps)); err != nil {
		return rep, err
	}
	rows := make([]store.AppRow, len(apps))
	for i, a := range apps {
		rows[i] = a
	}
	removed, err := j.st.PutApps(ctx, rows, now)
	if err != nil {
		return rep, err
	}

	rep.Processed = corpus.Len() + models.Len()
	rep.Note("boards", written)
	rep.Note("apps", len(apps))
	rep.Note("appsRemoved", int(removed))
	return rep, nil
}

// fillHotRepos reads back the developer rows' showpiece repos, only those,
// for their taglines and spark: the corpus does not carry history. The spark
// ends on the latest day any of them has a point for, at most today, so a
// run before the day's fetch still shows thirty whole days.
func (j *Boards) fillHotRepos(ctx context.Context, devBoards map[string][]boards.Developer, day string) error {
	all := make([][]boards.Developer, 0, len(devBoards))
	for _, rows := range devBoards {
		all = append(all, rows)
	}
	ids := boards.HotRepoIDs(all...)
	src := make(map[string]boards.HotRepoSource, len(ids))
	end := ""
	for start := 0; start < len(ids); start += hotRepoBatch {
		batch := ids[start:min(start+hotRepoBatch, len(ids))]
		cur, err := j.st.Items().Find(ctx, bson.M{"source": item.SourceGitHub, "externalId": bson.M{"$in": batch}},
			options.Find().SetProjection(boards.HotRepoProjection()))
		if err != nil {
			return fmt.Errorf("read hot repos: %w", err)
		}
		var rows []boards.HotRepoSource
		if err := cur.All(ctx, &rows); err != nil {
			return fmt.Errorf("read hot repos: %w", err)
		}
		for _, r := range rows {
			src[r.ExternalID] = r
			for _, p := range r.History {
				if p.D > end && p.D <= day {
					end = p.D
				}
			}
		}
	}
	if end == "" {
		end = day
	}
	for _, rows := range devBoards {
		boards.FillHotRepos(rows, src, end)
	}
	return nil
}

// hotRepoBatch bounds the ids of one $in read.
const hotRepoBatch = 1000

// profiles loads the developer profiles the developer boards join on.
func (j *Boards) profiles(ctx context.Context) (map[string]boards.Profile, error) {
	cur, err := j.st.Developers().Find(ctx, bson.M{}, options.Find().SetProjection(bson.M{
		"login": 1, "type": 1, "name": 1, "twitterUsername": 1, "followers": 1, "company": 1, "avatarUrl": 1, "bio": 1,
	}))
	if err != nil {
		return nil, fmt.Errorf("read developers: %w", err)
	}
	var rows []boards.Profile
	if err := cur.All(ctx, &rows); err != nil {
		return nil, fmt.Errorf("read developers: %w", err)
	}
	out := make(map[string]boards.Profile, len(rows))
	for _, p := range rows {
		out[p.Login] = p
	}
	return out, nil
}

// readAll decodes every item matching filter through projection into add.
// A row that does not decode is counted as failed and skipped.
func readAll[T any](ctx context.Context, st *store.Store, filter, projection bson.M, rep *worker.Report, add func(T)) error {
	cur, err := st.Items().Find(ctx, filter, options.Find().SetBatchSize(2000).SetProjection(projection))
	if err != nil {
		return fmt.Errorf("read items: %w", err)
	}
	defer cur.Close(ctx)
	for cur.Next(ctx) {
		var row T
		if err := cur.Decode(&row); err != nil {
			rep.Failed++
			continue
		}
		add(row)
	}
	if err := cur.Err(); err != nil {
		return fmt.Errorf("read items: %w", err)
	}
	return nil
}
