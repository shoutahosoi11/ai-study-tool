package persistence

import (
	"context"
	"database/sql"
	"errors"
	"sort"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/shout/ai-study-tool/backend/internal/domain"
)

func openFollowIntegrationDB(t *testing.T, names ...string) (*sql.DB, map[string]uuid.UUID) {
	t.Helper()
	db := openSocialQueueIntegrationDB(t)
	t.Cleanup(func() { db.Close() })
	rollbackSocialRepositoryMigrations(t, db)
	applySocialRepositoryMigrations(t, db)
	resetSocialRepositoryIntegrationDB(t, db)

	users := map[string]uuid.UUID{}
	for _, name := range names {
		users[name] = insertSocialQueueUser(t, db, name)
	}
	return db, users
}

// listFollows returns every follow as "who>whom", sorted.
func listFollows(t *testing.T, db *sql.DB, users map[string]uuid.UUID) string {
	t.Helper()
	names := map[uuid.UUID]string{}
	for name, id := range users {
		names[id] = name
	}
	rows, err := db.Query(`SELECT follower_id, followee_id FROM follows`)
	if err != nil {
		t.Fatalf("list follows: %v", err)
	}
	defer rows.Close()

	follows := []string{}
	for rows.Next() {
		var followerID, followeeID uuid.UUID
		if err := rows.Scan(&followerID, &followeeID); err != nil {
			t.Fatalf("scan follow: %v", err)
		}
		follows = append(follows, names[followerID]+">"+names[followeeID])
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("list follows: %v", err)
	}
	sort.Strings(follows)
	return strings.Join(follows, " ")
}

func TestFollowTwiceRecordsOneFollowIntegration(t *testing.T) {
	db, users := openFollowIntegrationDB(t, "me", "b")
	repo := NewSocialRepository(db)

	for attempt := 1; attempt <= 2; attempt++ {
		if err := repo.Follow(context.Background(), users["me"].String(), users["b"].String()); err != nil {
			t.Fatalf("follow attempt %d: %v", attempt, err)
		}
	}

	if got := listFollows(t, db, users); got != "me>b" {
		t.Fatalf("follows = %q, want %q", got, "me>b")
	}
}

func TestUnfollowAlreadyUnfollowedUserSucceedsIntegration(t *testing.T) {
	db, users := openFollowIntegrationDB(t, "me", "b", "c")
	insertFollow(t, db, users["c"], users["b"])
	repo := NewSocialRepository(db)

	if err := repo.Unfollow(context.Background(), users["me"].String(), users["b"].String()); err != nil {
		t.Fatalf("unfollow: %v", err)
	}

	if got := listFollows(t, db, users); got != "c>b" {
		t.Fatalf("follows = %q, want %q", got, "c>b")
	}
}

func TestUnfollowRemovesOnlyThatFollowIntegration(t *testing.T) {
	db, users := openFollowIntegrationDB(t, "me", "b", "c", "d")
	for _, follow := range [][2]string{{"me", "b"}, {"me", "c"}, {"d", "b"}, {"b", "me"}} {
		insertFollow(t, db, users[follow[0]], users[follow[1]])
	}
	repo := NewSocialRepository(db)

	if err := repo.Unfollow(context.Background(), users["me"].String(), users["b"].String()); err != nil {
		t.Fatalf("unfollow: %v", err)
	}

	if got, want := listFollows(t, db, users), "b>me d>b me>c"; got != want {
		t.Fatalf("follows = %q, want %q", got, want)
	}
}

func TestFollowMissingUserReturnsNotFoundIntegration(t *testing.T) {
	db, users := openFollowIntegrationDB(t, "me")
	repo := NewSocialRepository(db)

	err := repo.Follow(context.Background(), users["me"].String(), uuid.NewString())

	if !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("follow error = %v, want %v", err, domain.ErrNotFound)
	}
}

func TestUnfollowMissingUserReturnsNotFoundIntegration(t *testing.T) {
	db, users := openFollowIntegrationDB(t, "me")
	repo := NewSocialRepository(db)

	err := repo.Unfollow(context.Background(), users["me"].String(), uuid.NewString())

	if !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("unfollow error = %v, want %v", err, domain.ErrNotFound)
	}
}
