package store

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"

	"github.com/elbaldfun/ghta/internal/domain"
	"github.com/elbaldfun/ghta/internal/item"
)

// ErrNoDeveloper is returned by Developer for a login with no profile.
var ErrNoDeveloper = errors.New("no such developer")

// Developer returns the stored GitHub profile of login.
func (s *Store) Developer(ctx context.Context, login string) (domain.Developer, error) {
	var d domain.Developer
	err := s.Developers().FindOne(ctx, bson.M{"login": login}).Decode(&d)
	if errors.Is(err, mongo.ErrNoDocuments) {
		return d, ErrNoDeveloper
	}
	if err != nil {
		return d, fmt.Errorf("developer %s: %w", login, err)
	}
	return d, nil
}

// OwnerRelease is one repo's latest release.
type OwnerRelease struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Tag         string    `json:"tag"`
	PublishedAt time.Time `json:"publishedAt"`
}

// OwnerReleases returns the latest releases of owner's live repos, newest
// first, one per repo: the items keep only each repo's latest release.
func (s *Store) OwnerReleases(ctx context.Context, owner string, n int) ([]OwnerRelease, error) {
	cur, err := s.Items().Find(ctx, bson.M{
		"source":                       item.SourceGitHub,
		"externalId":                   bson.M{"$regex": "^" + regexp.QuoteMeta(owner) + "/"},
		"stale":                        bson.M{"$ne": true},
		"gh.latestRelease.publishedAt": bson.M{"$exists": true},
	}, options.Find().
		SetProjection(bson.M{"externalId": 1, "name": 1, "gh.latestRelease": 1}).
		SetSort(bson.D{{Key: "gh.latestRelease.publishedAt", Value: -1}, {Key: "externalId", Value: 1}}).
		SetLimit(int64(n)))
	if err != nil {
		return nil, fmt.Errorf("owner releases: %w", err)
	}
	var rows []struct {
		ExternalID string `bson:"externalId"`
		Name       string `bson:"name"`
		Gh         struct {
			LatestRelease item.ReleaseRef `bson:"latestRelease"`
		} `bson:"gh"`
	}
	if err := cur.All(ctx, &rows); err != nil {
		return nil, fmt.Errorf("owner releases: %w", err)
	}
	out := make([]OwnerRelease, 0, len(rows))
	for _, r := range rows {
		out = append(out, OwnerRelease{ID: r.ExternalID, Name: r.Name, Tag: r.Gh.LatestRelease.Tag,
			PublishedAt: r.Gh.LatestRelease.PublishedAt})
	}
	return out, nil
}
