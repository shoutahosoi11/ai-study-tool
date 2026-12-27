package persistence

import (
	"context"
	"database/sql"
	"testing"

	"github.com/google/uuid"
	"github.com/shout/ai-study-tool/backend/internal/domain"
)

// me follows b and c. d, e and f follow me. g follows h. nobody is connected to loner.
func TestFollowStatsRepositoryIntegration(t *testing.T) {
	db := openSocialQueueIntegrationDB(t)
	defer db.Close()
	rollbackSocialRepositoryMigrations(t, db)
	applySocialRepositoryMigrations(t, db)
	resetSocialRepositoryIntegrationDB(t, db)

	users := map[string]uuid.UUID{}
	for _, name := range []string{"me", "b", "c", "d", "e", "f", "g", "h", "loner"} {
		users[name] = insertSocialQueueUser(t, db, name)
	}
	for _, follow := range [][2]string{{"me", "b"}, {"me", "c"}, {"d", "me"}, {"e", "me"}, {"f", "me"}, {"g", "h"}} {
		insertFollow(t, db, users[follow[0]], users[follow[1]])
	}
	repo := NewSocialRepository(db)

	cases := []struct {
		name   string
		viewer string
		target string
		want   domain.FollowStats
	}{
		{name: "C01 own counts", viewer: "me", target: "me", want: domain.FollowStats{FollowerCount: 3, FollowingCount: 2}},
		{name: "C02 counts of the target seen by a user the target follows", viewer: "b", target: "me", want: domain.FollowStats{FollowerCount: 3, FollowingCount: 2}},
		{name: "C02 is_following is the viewer's relation", viewer: "d", target: "me", want: domain.FollowStats{FollowerCount: 3, FollowingCount: 2, IsFollowing: true}},
		{name: "C03 zero follows", viewer: "me", target: "loner", want: domain.FollowStats{}},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := repo.GetFollowStats(context.Background(), users[tc.viewer].String(), users[tc.target].String())
			if err != nil {
				t.Fatalf("get follow stats: %v", err)
			}
			if *got != tc.want {
				t.Fatalf("follow stats = %+v, want %+v", *got, tc.want)
			}
		})
	}
}

func insertFollow(t *testing.T, db *sql.DB, followerID, followeeID uuid.UUID) {
	t.Helper()
	if _, err := db.Exec(`INSERT INTO follows (follower_id, followee_id) VALUES ($1, $2)`, followerID, followeeID); err != nil {
		t.Fatalf("insert follow: %v", err)
	}
}
