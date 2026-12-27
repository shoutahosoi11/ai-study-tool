package persistence

import (
	"context"
	"database/sql"
	"fmt"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shout/ai-study-tool/backend/internal/domain"
	"github.com/shout/ai-study-tool/backend/internal/usecase"
)

var followListStart = time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)

// insertFollowsInOrder records "who>whom" follows, each one minute newer than the one before.
func insertFollowsInOrder(t *testing.T, db *sql.DB, users map[string]uuid.UUID, follows ...string) {
	t.Helper()
	for i, follow := range follows {
		follower, followee, _ := strings.Cut(follow, ">")
		insertFollowAt(t, db, users[follower], users[followee], followListStart.Add(time.Duration(i)*time.Minute))
	}
}

func insertFollowAt(t *testing.T, db *sql.DB, followerID, followeeID uuid.UUID, followedAt time.Time) {
	t.Helper()
	if _, err := db.Exec(`INSERT INTO follows (follower_id, followee_id, created_at) VALUES ($1, $2, $3)`, followerID, followeeID, followedAt); err != nil {
		t.Fatalf("insert follow: %v", err)
	}
}

// joinFollowListNames returns the names of the rows in order, with "*" on the ones the viewer follows.
func joinFollowListNames(users map[string]uuid.UUID, page *domain.FollowListPage) string {
	names := map[string]string{}
	for name, id := range users {
		names[id.String()] = name
	}
	listed := []string{}
	for _, user := range page.Users {
		name := names[user.ID]
		if user.IsFollowing {
			name += "*"
		}
		listed = append(listed, name)
	}
	return strings.Join(listed, " ")
}

func TestFollowListsShowTheRightPeopleNewestFirstIntegration(t *testing.T) {
	db, users := openFollowIntegrationDB(t, "me", "a", "b", "c", "d", "g", "h", "loner")
	insertFollowsInOrder(t, db, users, "me>b", "me>c", "me>d", "d>me", "b>me", "g>h", "a>d", "a>me", "a>h", "g>a")
	social := usecase.NewSocialUsecase(NewSocialRepository(db))

	cases := []struct {
		name   string
		list   func(ctx context.Context, viewerID, userID, cursor string, limit int) (*domain.FollowListPage, error)
		target string
		want   string
	}{
		{name: "people I follow", list: social.ListFollowing, target: "me", want: "d* c* b*"},
		{name: "my followers", list: social.ListFollowers, target: "me", want: "a b* d*"},
		{name: "people another user follows", list: social.ListFollowing, target: "a", want: "h me d*"},
		{name: "followers of another user", list: social.ListFollowers, target: "a", want: "g"},
		{name: "nobody", list: social.ListFollowers, target: "loner", want: ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			page, err := tc.list(context.Background(), users["me"].String(), users[tc.target].String(), "", 20)
			if err != nil {
				t.Fatalf("list: %v", err)
			}
			if got := joinFollowListNames(users, page); got != tc.want {
				t.Fatalf("list = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestDeletedAccountLeavesTheFollowerListAndCountIntegration(t *testing.T) {
	db, users := openFollowIntegrationDB(t, "me", "b", "c")
	insertFollowsInOrder(t, db, users, "b>me", "c>me")
	repo := NewSocialRepository(db)

	if _, err := db.Exec(`DELETE FROM users WHERE id = $1`, users["c"]); err != nil {
		t.Fatalf("delete user: %v", err)
	}

	stats, err := repo.GetFollowStats(context.Background(), users["me"].String(), users["me"].String())
	if err != nil {
		t.Fatalf("get follow stats: %v", err)
	}
	if stats.FollowerCount != 1 {
		t.Fatalf("follower count = %d, want 1", stats.FollowerCount)
	}
	page, err := usecase.NewSocialUsecase(repo).ListFollowers(context.Background(), users["me"].String(), users["me"].String(), "", 20)
	if err != nil {
		t.Fatalf("list followers: %v", err)
	}
	if got := joinFollowListNames(users, page); got != "b" {
		t.Fatalf("followers = %q, want %q", got, "b")
	}
}

// openCrowdDB makes "me" follow the given number of users.
// The user who is followed first is "p01"; followedAt gives the time of the n-th follow.
func openCrowdDB(t *testing.T, size int, followedAt func(n int) time.Time) (*sql.DB, map[string]uuid.UUID) {
	t.Helper()
	names := []string{"me"}
	for n := 1; n <= size; n++ {
		names = append(names, fmt.Sprintf("p%02d", n))
	}
	db, users := openFollowIntegrationDB(t, names...)
	for n := 1; n <= size; n++ {
		insertFollowAt(t, db, users["me"], users[names[n]], followedAt(n))
	}
	return db, users
}

func everyMinute(n int) time.Time {
	return followListStart.Add(time.Duration(n) * time.Minute)
}

type followListReader func(ctx context.Context, viewerID, userID, cursor string, limit int) (*domain.FollowListPage, error)

// readFollowListPage reads one page of the list of "me" with the default size.
func readFollowListPage(t *testing.T, list followListReader, users map[string]uuid.UUID, cursor string) *domain.FollowListPage {
	t.Helper()
	page, err := list(context.Background(), users["me"].String(), users["me"].String(), cursor, 0)
	if err != nil {
		t.Fatalf("read page after %q: %v", cursor, err)
	}
	return page
}

// namesDownTo returns "p<first>* ... p<last>*", the names in the order of the newest follow first.
func namesDownTo(first, last int) string {
	names := []string{}
	for n := first; n >= last; n-- {
		names = append(names, fmt.Sprintf("p%02d*", n))
	}
	return strings.Join(names, " ")
}

func TestFollowListContinuesFromTheCursorIntegration(t *testing.T) {
	db, users := openCrowdDB(t, 21, everyMinute)
	social := usecase.NewSocialUsecase(NewSocialRepository(db))

	first := readFollowListPage(t, social.ListFollowing, users, "")
	if got, want := joinFollowListNames(users, first), namesDownTo(21, 2); got != want {
		t.Fatalf("first page = %q, want %q", got, want)
	}
	if first.NextCursor == "" {
		t.Fatal("first page has no cursor although one more user is left")
	}

	second := readFollowListPage(t, social.ListFollowing, users, first.NextCursor)
	if got, want := joinFollowListNames(users, second), namesDownTo(1, 1); got != want {
		t.Fatalf("second page = %q, want %q", got, want)
	}
	if second.NextCursor != "" {
		t.Fatalf("last page has the cursor %q", second.NextCursor)
	}
}

// readWholeFollowList reads the list of "me" page by page until there is no cursor.
func readWholeFollowList(t *testing.T, list followListReader, users map[string]uuid.UUID) []string {
	t.Helper()
	listed := []string{}
	cursor := ""
	for pages := 0; pages < 10; pages++ {
		page := readFollowListPage(t, list, users, cursor)
		listed = append(listed, strings.Fields(joinFollowListNames(users, page))...)
		cursor = page.NextCursor
		if cursor == "" {
			return listed
		}
	}
	t.Fatal("the list never ends")
	return nil
}

func requireEveryoneOnce(t *testing.T, listed []string, size int) {
	t.Helper()
	sorted := append([]string(nil), listed...)
	sort.Sort(sort.Reverse(sort.StringSlice(sorted)))
	if got, want := strings.Join(sorted, " "), namesDownTo(size, 1); got != want {
		t.Fatalf("listed people = %q, want each once: %q", got, want)
	}
}

func TestFollowListWithTheSameFollowTimeShowsEveryoneOnceIntegration(t *testing.T) {
	db, users := openCrowdDB(t, 21, func(int) time.Time { return followListStart })
	social := usecase.NewSocialUsecase(NewSocialRepository(db))

	listed := readWholeFollowList(t, social.ListFollowing, users)
	requireEveryoneOnce(t, listed, 21)

	again := readWholeFollowList(t, social.ListFollowing, users)
	if strings.Join(again, " ") != strings.Join(listed, " ") {
		t.Fatalf("order changed from %v to %v", listed, again)
	}
}

func TestFollowListWithExactlyOnePageHasNoCursorIntegration(t *testing.T) {
	db, users := openCrowdDB(t, 20, everyMinute)
	social := usecase.NewSocialUsecase(NewSocialRepository(db))

	page := readFollowListPage(t, social.ListFollowing, users, "")

	if len(page.Users) != 20 || page.NextCursor != "" {
		t.Fatalf("got %d users and cursor %q, want 20 users and no cursor", len(page.Users), page.NextCursor)
	}
}

func TestFollowListKeepsMicrosecondOrderIntegration(t *testing.T) {
	db, users := openCrowdDB(t, 21, func(n int) time.Time {
		return followListStart.Add(time.Duration(n) * time.Microsecond)
	})
	social := usecase.NewSocialUsecase(NewSocialRepository(db))

	listed := readWholeFollowList(t, social.ListFollowing, users)

	if got, want := strings.Join(listed, " "), namesDownTo(21, 1); got != want {
		t.Fatalf("list = %q, want %q", got, want)
	}
}

func TestFollowListContinuesAfterUnfollowsIntegration(t *testing.T) {
	cases := []struct {
		name       string
		size       int
		unfollowed []string
	}{
		{name: "three shown users", size: 25, unfollowed: []string{"p25", "p15", "p10"}},
		{name: "the last shown user, where the cursor points", size: 25, unfollowed: []string{"p06"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			db, users := openCrowdDB(t, tc.size, everyMinute)
			social := usecase.NewSocialUsecase(NewSocialRepository(db))
			first := readFollowListPage(t, social.ListFollowing, users, "")
			for _, name := range tc.unfollowed {
				if err := social.Unfollow(context.Background(), users["me"].String(), users[name].String()); err != nil {
					t.Fatalf("unfollow %s: %v", name, err)
				}
			}

			second := readFollowListPage(t, social.ListFollowing, users, first.NextCursor)

			if got, want := joinFollowListNames(users, second), namesDownTo(5, 1); got != want {
				t.Fatalf("second page = %q, want %q", got, want)
			}
		})
	}
}

func TestFollowerListContinuesAfterANewFollowerIntegration(t *testing.T) {
	names := []string{"me", "new"}
	for n := 1; n <= 21; n++ {
		names = append(names, fmt.Sprintf("p%02d", n))
	}
	db, users := openFollowIntegrationDB(t, names...)
	for n := 1; n <= 21; n++ {
		insertFollowAt(t, db, users[names[n+1]], users["me"], everyMinute(n))
	}
	social := usecase.NewSocialUsecase(NewSocialRepository(db))
	first := readFollowListPage(t, social.ListFollowers, users, "")
	insertFollowAt(t, db, users["new"], users["me"], everyMinute(22))

	second := readFollowListPage(t, social.ListFollowers, users, first.NextCursor)

	if got := joinFollowListNames(users, second); got != "p01" {
		t.Fatalf("second page = %q, want %q", got, "p01")
	}
}
