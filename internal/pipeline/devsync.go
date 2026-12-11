package pipeline

import (
	"context"
	"errors"
	"log/slog"
	"sort"
	"strings"
	"time"

	"github.com/elbaldfun/ghta/internal/domain"
	"github.com/elbaldfun/ghta/internal/source/github"
	"github.com/elbaldfun/ghta/internal/store"
	"github.com/elbaldfun/ghta/internal/worker"
)

const (
	devRefreshAfter = 14 * 24 * time.Hour
	devWriteBatch   = 100

	// devMaxPerRun caps the profiles one run asks GitHub for. A profile costs
	// one REST request (5,000 an hour) and takes about 0.7 s, so a full run is
	// about 50 minutes and fits in one hour's budget. 48,000 owners refreshed
	// every 14 days need about 3,500 a day, so the cap keeps up; a backlog
	// (a cohort fetched on the same day, nights without a run) drains over a
	// few nights instead of holding the runner for most of a day.
	devMaxPerRun = 4000

	// A run also ends after devMaxRunTime, or after devMaxFailStreak failures
	// in a row (GitHub or the network down: each request can take its full
	// timeout, and such failures carry no rate headers to stop on).
	devMaxRunTime    = 55 * time.Minute
	devMaxFailStreak = 20
)

// UserFetcher is the part of the GitHub adapter DevSync needs.
type UserFetcher interface {
	FetchUser(ctx context.Context, login string) (*github.UserProfile, github.RateInfo, error)
}

// DevSync keeps the developers collection: for every account that owns a
// tracked repository it fetches the GitHub profile and stores it. Profiles
// fetched within the last two weeks are skipped, so the sweep is incremental
// and an interrupted one continues where it stopped.
//
// A run is bounded so it never holds the runner (the ios job waits behind the
// pipeline): it takes at most maxPerRun due accounts, never-fetched ones first
// and then the oldest profiles, and it stops when the rate budget runs low
// instead of waiting an hour for the reset. What is left is the next run's.
// Taking the oldest first also spreads a cohort that came due on one day
// over the following nights.
type DevSync struct {
	st         *store.Store
	gh         UserFetcher
	rateBuffer int
	maxPerRun  int
	log        *slog.Logger
	now        func() time.Time
	wait       func(ctx context.Context, d time.Duration)
}

func NewDevSync(st *store.Store, gh UserFetcher, rateBuffer int, log *slog.Logger) *DevSync {
	if log == nil {
		log = slog.Default()
	}
	return &DevSync{st: st, gh: gh, rateBuffer: max(rateBuffer, 0), maxPerRun: devMaxPerRun, log: log, now: time.Now, wait: sleepCtx}
}

func (*DevSync) Name() string { return "devsync" }

func (j *DevSync) Run(ctx context.Context) (rep worker.Report, err error) {
	owners, err := j.st.Owners(ctx)
	if err != nil {
		return rep, err
	}
	fetched, err := j.st.DeveloperFetchedAt(ctx)
	if err != nil {
		return rep, err
	}
	queue, skipped := dueOwners(owners, fetched, j.now().Add(-devRefreshAfter))
	due := len(queue)
	if len(queue) > j.maxPerRun {
		queue = queue[:j.maxPerRun]
	}
	asked, notFound, streak := 0, 0, 0
	stop := "" // why the run ended early: rate, failures, time
	defer func() {
		rep.Note("owners", len(owners))
		rep.Note("fresh", skipped)
		rep.Note("due", due)
		rep.Note("left", due-asked)
		rep.Note("notFound", notFound)
		if stop != "" {
			rep.Note("stop", stop)
		}
	}()

	var buf []domain.Developer
	// Profiles already fetched are written even when the run is being shut
	// down: the requests are spent.
	flush := func() error {
		if len(buf) == 0 {
			return nil
		}
		err := j.st.UpsertDevelopers(context.WithoutCancel(ctx), buf)
		if err == nil {
			rep.Processed += len(buf)
		}
		buf = buf[:0]
		return err
	}

	start := j.now()
	for _, login := range queue {
		if ctx.Err() != nil {
			break
		}
		if j.now().Sub(start) >= devMaxRunTime {
			stop = "time"
			break
		}
		u, rate, err := j.gh.FetchUser(ctx, login)
		asked++
		if err != nil && !errors.Is(err, github.ErrUserNotFound) {
			streak++
		} else {
			streak = 0
		}
		switch {
		case errors.Is(err, github.ErrUserNotFound):
			notFound++
		case err != nil:
			if ctx.Err() == nil {
				rep.Failed++
				j.log.Warn("devsync: fetch failed", "login", login, "err", err)
			}
		default:
			buf = append(buf, domain.Developer{
				Login: u.Login, Type: u.Type, Name: u.Name, Company: u.Company, Blog: u.Blog,
				Location: u.Location, Bio: u.Bio, TwitterUsername: u.TwitterUsername,
				Followers: u.Followers, Following: u.Following, PublicRepos: u.PublicRepos,
				AvatarURL: u.AvatarURL, GHCreatedAt: u.CreatedAt, FetchedAt: j.now().UTC(),
			})
			if len(buf) >= devWriteBatch {
				if err := flush(); err != nil {
					return rep, err
				}
			}
		}
		switch {
		case errors.Is(err, github.ErrRateLimited) || rateLow(rate, j.rateBuffer):
			stop = "rate"
		case streak >= devMaxFailStreak:
			stop = "failures"
		}
		if stop != "" {
			break
		}
	}
	if stop != "" {
		j.log.Info("devsync: ending the run early, the rest is the next run's", "why", stop, "left", due-asked)
	}
	if err := flush(); err != nil {
		return rep, err
	}
	return rep, ctx.Err()
}

// dueOwners lists the owners whose profile is missing or older than cut,
// never-fetched first and then oldest first; skipped counts the fresh ones.
// Logins match case-insensitively, as GitHub's do.
func dueOwners(owners []string, fetched map[string]time.Time, cut time.Time) (due []string, skipped int) {
	type entry struct {
		login string
		at    time.Time // zero: never fetched
	}
	var es []entry
	seen := make(map[string]bool, len(owners))
	for _, o := range owners {
		k := strings.ToLower(o)
		if seen[k] {
			continue
		}
		seen[k] = true
		at := fetched[k]
		if !at.IsZero() && !at.Before(cut) {
			skipped++
			continue
		}
		es = append(es, entry{o, at})
	}
	sort.SliceStable(es, func(a, b int) bool { return es[a].at.Before(es[b].at) })
	due = make([]string, len(es))
	for i, e := range es {
		due[i] = e.login
	}
	return due, skipped
}

// rateLow reports whether a REST answer says the hourly budget is down to the
// buffer (Remaining is -1 when the answer carried no rate headers).
func rateLow(rate github.RateInfo, buffer int) bool {
	return rate.Remaining >= 0 && rate.Remaining <= buffer && !rate.Reset.IsZero()
}
