package boards

import (
	"math"
	"sort"
	"time"

	"go.mongodb.org/mongo-driver/bson"

	"github.com/elbaldfun/ghta/internal/item"
)

// Developer boards rank individuals (never organisations) by the repos they
// own: "rising" by the week's star gain (growth7) with a track-record floor, "merit" by
// log-summed stars, which rewards a body of work over one lucky hit.
const (
	DevRising = "rising"
	DevMerit  = "merit"

	// DevTopN is how deep a developer board goes.
	DevTopN = 500
	// risingStarFloor keeps a brand-new repo's one-week spike off the top.
	risingStarFloor = 2000
)

// Profile is what the boards need of a developers document.
type Profile struct {
	Login           string `bson:"login"`
	Type            string `bson:"type"`
	Name            string `bson:"name"`
	TwitterUsername string `bson:"twitterUsername"`
	Followers       int    `bson:"followers"`
	Company         string `bson:"company"`
	AvatarURL       string `bson:"avatarUrl"`
	Bio             string `bson:"bio"`
}

// profileUser is the developers.type of an individual.
const profileUser = "User"

type Developer struct {
	Login           string `bson:"login" json:"login"`
	Name            string `bson:"name,omitempty" json:"name,omitempty"`
	TwitterUsername string `bson:"twitterUsername,omitempty" json:"twitterUsername,omitempty"`
	Followers       int    `bson:"followers" json:"followers"`
	Company         string `bson:"company,omitempty" json:"company,omitempty"`
	AvatarURL       string `bson:"avatarUrl,omitempty" json:"avatarUrl,omitempty"`
	Bio             string `bson:"bio,omitempty" json:"bio,omitempty"`
	RepoCount       int    `bson:"repoCount" json:"repoCount"`
	TotalStars      int    `bson:"totalStars" json:"totalStars"`
	TopRepo         string `bson:"topRepo,omitempty" json:"topRepo,omitempty"`
	TopRepoStars    int    `bson:"topRepoStars" json:"topRepoStars"`
	Growth          int    `bson:"growth" json:"growth"`
	// Growth7 is the week's star gain summed over the owner's repos in the
	// group: the rising board's order.
	Growth7 int     `bson:"growth7" json:"growth7"`
	Score   float64 `bson:"score" json:"score"`
	// HotRepo is the repo with the week's largest gain, the row's showpiece;
	// Spark is its daily star gain over the last SparkDays days, oldest first.
	HotRepo *DevRepo `bson:"hotRepo,omitempty" json:"hotRepo,omitempty"`
	Spark   []int    `bson:"spark,omitempty" json:"spark,omitempty"`
}

// DevRepo is what a developer row shows of its showpiece repo. TaglineZh and
// Spark are filled by the boards job from a second read of just these repos,
// so the corpus never holds every item's history.
type DevRepo struct {
	ID          string   `bson:"id" json:"id"`
	Name        string   `bson:"name" json:"name"`
	Description string   `bson:"description,omitempty" json:"description,omitempty"`
	TaglineZh   string   `bson:"taglineZh,omitempty" json:"taglineZh,omitempty"`
	TaglineEn   string   `bson:"taglineEn,omitempty" json:"taglineEn,omitempty"`
	Type        string   `bson:"type,omitempty" json:"type,omitempty"`
	Domain      []string `bson:"domain,omitempty" json:"domain,omitempty"`
	Stars       int      `bson:"stars" json:"stars"`
	D7          int      `bson:"d7" json:"d7"`
}

// SparkDays is how many daily gains a developer row's spark holds.
const SparkDays = 30

// Developers returns the rising and merit boards of one domain group.
func (c *Corpus) Developers(g Group, profiles map[string]Profile) (rising, merit []Developer) {
	type acc struct {
		stars, merit, growth, growth7 float64
		repos                         int
		top                           top
		hot                           *Row
	}
	byOwner := map[string]*acc{}
	for i := range c.rows {
		r := &c.rows[i]
		if r.Gh == nil || r.Gh.Owner == "" || !g.has(r) {
			continue
		}
		a := byOwner[r.Gh.Owner]
		if a == nil {
			a = &acc{}
			byOwner[r.Gh.Owner] = a
		}
		a.stars += r.stars()
		a.merit += math.Log10(math.Max(r.stars(), 1))
		a.growth += r.d1()
		a.growth7 += r.d7()
		a.repos++
		a.top.offer(r)
		if a.hot == nil || hotter(r, a.hot) {
			a.hot = r
		}
	}

	for login, a := range byOwner {
		p, ok := profiles[login]
		if !ok || p.Type != profileUser {
			continue
		}
		d := Developer{
			Login: login, Name: p.Name, TwitterUsername: p.TwitterUsername, Followers: p.Followers,
			Company: p.Company, AvatarURL: p.AvatarURL, Bio: p.Bio,
			RepoCount: a.repos, TotalStars: int(a.stars), TopRepo: a.top.ID, TopRepoStars: int(a.top.Stars),
			Growth: int(a.growth), Growth7: int(a.growth7), HotRepo: hotRepo(a.hot),
		}
		d.Score = a.merit
		merit = append(merit, d)
		if a.stars >= risingStarFloor {
			d.Score = a.growth7
			rising = append(rising, d)
		}
	}
	return headDevelopers(rising), headDevelopers(merit)
}

// hotter orders a developer's repos for the showpiece: the week's gain, then
// stars, then the smaller id so reruns agree.
func hotter(r, than *Row) bool {
	if r.d7() != than.d7() {
		return r.d7() > than.d7()
	}
	if r.stars() != than.stars() {
		return r.stars() > than.stars()
	}
	return r.ExternalID < than.ExternalID
}

func hotRepo(r *Row) *DevRepo {
	return &DevRepo{ID: r.ExternalID, Name: r.Name, Description: r.Description, Type: r.Labels.Type,
		Domain: r.Labels.Domain, Stars: int(r.stars()), D7: int(r.d7())}
}

// HotRepoSource is what the boards job reads of each showpiece repo.
type HotRepoSource struct {
	ExternalID string       `bson:"externalId"`
	History    []item.Point `bson:"history"`
	Labels     struct {
		TaglineZh string `bson:"taglineZh"`
		TaglineEn string `bson:"taglineEn"`
	} `bson:"labels"`
}

// HotRepoProjection is the projection of HotRepoSource.
func HotRepoProjection() bson.M {
	return bson.M{"externalId": 1, "history": 1, "labels.taglineZh": 1, "labels.taglineEn": 1}
}

// HotRepoIDs lists the showpiece repos of the given boards, once each.
func HotRepoIDs(boards ...[]Developer) []string {
	seen := map[string]bool{}
	var out []string
	for _, rows := range boards {
		for _, d := range rows {
			if d.HotRepo != nil && !seen[d.HotRepo.ID] {
				seen[d.HotRepo.ID] = true
				out = append(out, d.HotRepo.ID)
			}
		}
	}
	sort.Strings(out)
	return out
}

// FillHotRepos sets each row's showpiece tagline and spark from the repos read
// back; a repo not read back keeps an empty tagline and no spark.
func FillHotRepos(rows []Developer, src map[string]HotRepoSource, end string) {
	for i := range rows {
		h := rows[i].HotRepo
		if h == nil {
			continue
		}
		s, ok := src[h.ID]
		if !ok {
			continue
		}
		h.TaglineZh, h.TaglineEn = s.Labels.TaglineZh, s.Labels.TaglineEn
		rows[i].Spark = Spark(s.History, end, SparkDays)
	}
}

// Spark is the daily gain of a history ring over the n days ending at end
// (a UTC date, "2006-01-02"), oldest first. A day without both its own and
// the previous day's point, or one that lost stars, counts as zero: the
// bars show gains, and a fetch gap is not a drop.
func Spark(history []item.Point, end string, n int) []int {
	v := make(map[string]float64, len(history))
	for _, p := range history {
		v[p.D] = p.V
	}
	last, err := time.Parse(dayLayout, end)
	out := make([]int, n)
	if err != nil {
		return out
	}
	for i := range out {
		day := last.AddDate(0, 0, i-n+1)
		cur, ok1 := v[day.Format(dayLayout)]
		prev, ok2 := v[day.AddDate(0, 0, -1).Format(dayLayout)]
		if ok1 && ok2 && cur > prev {
			out[i] = int(cur - prev)
		}
	}
	return out
}

func headDevelopers(rows []Developer) []Developer {
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].Score != rows[j].Score {
			return rows[i].Score > rows[j].Score
		}
		return rows[i].Login < rows[j].Login
	})
	if len(rows) > DevTopN {
		rows = rows[:DevTopN]
	}
	if rows == nil {
		rows = []Developer{}
	}
	return rows
}

// Topic boards rank GitHub topics: "hot" by the day's star gain summed over
// the repos carrying the topic, "popular" by how many repos carry it.
const (
	TopicHot     = "hot"
	TopicPopular = "popular"

	TopicTopN = 60
	// topicRepoFloor drops topics on too few repos to mean anything.
	topicRepoFloor = 5
)

type Topic struct {
	Topic        string  `bson:"topic" json:"topic"`
	RepoCount    int     `bson:"repoCount" json:"repoCount"`
	TotalStars   int     `bson:"totalStars" json:"totalStars"`
	Growth       int     `bson:"growth" json:"growth"`
	TopRepo      string  `bson:"topRepo,omitempty" json:"topRepo,omitempty"`
	TopRepoStars int     `bson:"topRepoStars" json:"topRepoStars"`
	Score        float64 `bson:"score" json:"score"`
}

// Topics returns the hot and popular boards of one domain group.
func (c *Corpus) Topics(g Group) (hot, popular []Topic) {
	type acc struct {
		stars, growth float64
		repos         int
		top           top
	}
	byTopic := map[string]*acc{}
	for i := range c.rows {
		r := &c.rows[i]
		if !g.has(r) {
			continue
		}
		for _, t := range r.Topics {
			a := byTopic[t]
			if a == nil {
				a = &acc{}
				byTopic[t] = a
			}
			a.stars += r.stars()
			a.growth += r.d1()
			a.repos++
			a.top.offer(r)
		}
	}
	for name, a := range byTopic {
		if a.repos < topicRepoFloor {
			continue
		}
		t := Topic{Topic: name, RepoCount: a.repos, TotalStars: int(a.stars), Growth: int(a.growth),
			TopRepo: a.top.ID, TopRepoStars: int(a.top.Stars)}
		t.Score = a.growth
		hot = append(hot, t)
		t.Score = float64(a.repos)
		popular = append(popular, t)
	}
	return headTopics(hot), headTopics(popular)
}

func headTopics(rows []Topic) []Topic {
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].Score != rows[j].Score {
			return rows[i].Score > rows[j].Score
		}
		return rows[i].Topic < rows[j].Topic
	})
	if len(rows) > TopicTopN {
		rows = rows[:TopicTopN]
	}
	if rows == nil {
		rows = []Topic{}
	}
	return rows
}

// dayLayout is the format of item.Point.D.
const dayLayout = "2006-01-02"
