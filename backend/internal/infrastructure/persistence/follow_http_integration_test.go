package persistence_test

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"sync/atomic"
	"testing"
	"time"

	firebaseauth "firebase.google.com/go/v4/auth"
	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
	"github.com/lib/pq"
	"github.com/shout/ai-study-tool/backend/internal/di"
	"github.com/shout/ai-study-tool/backend/internal/domain"
	"github.com/shout/ai-study-tool/backend/internal/handler"
	"github.com/shout/ai-study-tool/backend/internal/infrastructure/persistence"
	"github.com/shout/ai-study-tool/backend/internal/middleware"
	"github.com/shout/ai-study-tool/backend/internal/repository/postgres"
	"github.com/shout/ai-study-tool/backend/internal/router"
	"github.com/shout/ai-study-tool/backend/internal/usecase"
)

type unusedSessionVerifier struct{}

func (unusedSessionVerifier) VerifySessionCookieAndCheckRevoked(ctx context.Context, sessionCookie string) (*domain.AuthToken, error) {
	return nil, errors.New("not implemented")
}

type unusedExtensionTokens struct{}

func (unusedExtensionTokens) FindActiveByTokenHash(ctx context.Context, tokenHash string, now time.Time) (*domain.ExtensionToken, error) {
	return nil, errors.New("not implemented")
}

// tokenIsUIDVerifier signs in as the firebase uid written in the token.
type tokenIsUIDVerifier struct{}

func (tokenIsUIDVerifier) VerifyIDTokenAndCheckRevoked(ctx context.Context, idToken string) (*firebaseauth.Token, error) {
	return &firebaseauth.Token{UID: idToken}, nil
}

type unlimitedRateLimitStore struct{}

func (unlimitedRateLimitStore) IncrementAndCheck(ctx context.Context, userID, bucket string, limit int64) (int64, bool, error) {
	return 1, false, nil
}

// newFollowAPI serves the real routes, handlers, usecases and repositories on the given database.
func newFollowAPI(t *testing.T, db *sql.DB) *echo.Echo {
	t.Helper()
	sessionAuth, err := middleware.NewSessionAuthMiddleware(unusedSessionVerifier{}, "development")
	if err != nil {
		t.Fatalf("session auth: %v", err)
	}
	bearerAuth, err := middleware.NewFirebaseMiddleware(tokenIsUIDVerifier{})
	if err != nil {
		t.Fatalf("bearer auth: %v", err)
	}
	extensionAuth, err := middleware.NewExtensionAuthMiddleware(unusedExtensionTokens{})
	if err != nil {
		t.Fatalf("extension auth: %v", err)
	}
	hybridAuth, err := middleware.NewHybridAuthMiddleware(sessionAuth, bearerAuth, extensionAuth, middleware.NewCSRFMiddleware("development"), "development")
	if err != nil {
		t.Fatalf("hybrid auth: %v", err)
	}
	rateLimit, err := middleware.NewRateLimitMiddleware(unlimitedRateLimitStore{}, "social", 1)
	if err != nil {
		t.Fatalf("rate limit: %v", err)
	}

	users := usecase.NewUserUsecase(postgres.NewUserRepository(db))
	social := usecase.NewSocialUsecase(persistence.NewSocialRepository(db))
	e := echo.New()
	router.RegisterAPI(e, &di.Container{
		HybridAuthMiddleware:      hybridAuth,
		SocialRateLimitMiddleware: rateLimit,
		UserHandler:               handler.NewUserHandler(users, nil, social),
		SocialHandler:             handler.NewSocialHandler(social, nil, users),
	})
	return e
}

func openFollowAPIDB(t *testing.T, names ...string) (*sql.DB, map[string]uuid.UUID) {
	t.Helper()
	db, users := persistence.OpenFollowIntegrationDB(t, names...)
	for _, file := range []string{
		"025_add_users_default_question_count.sql",
		"034_add_users_last_sync_at.sql",
		"038_add_users_subscription_columns.sql",
	} {
		persistence.ApplyIntegrationMigration(t, db, file)
	}
	return db, users
}

type followListBody struct {
	Users []struct {
		ID string `json:"id"`
	} `json:"users"`
	NextCursor string `json:"next_cursor"`
}

// callFollowAPI sends a request as the given user and decodes the response into body.
func callFollowAPI(t *testing.T, e *echo.Echo, db *sql.DB, viewerID uuid.UUID, method, path string, body any) {
	t.Helper()
	var firebaseUID string
	if err := db.QueryRow(`SELECT firebase_uid FROM users WHERE id = $1`, viewerID).Scan(&firebaseUID); err != nil {
		t.Fatalf("read firebase uid: %v", err)
	}
	req := httptest.NewRequest(method, "/api/v1/users/"+path, nil)
	req.Header.Set("Authorization", "Bearer "+firebaseUID)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("%s %s: status = %d %s", method, path, rec.Code, rec.Body.String())
	}
	if err := json.Unmarshal(rec.Body.Bytes(), body); err != nil {
		t.Fatalf("decode %s %s: %v", method, path, err)
	}
}

func TestFollowAndUnfollowChangeTheListAndTheCountOverHTTPIntegration(t *testing.T) {
	db, users := openFollowAPIDB(t, "me", "b")
	e := newFollowAPI(t, db)
	me, b := users["me"], users["b"]

	requireFollowing := func(want ...string) {
		t.Helper()
		var list followListBody
		callFollowAPI(t, e, db, me, http.MethodGet, me.String()+"/following", &list)
		listed := []string{}
		for _, user := range list.Users {
			listed = append(listed, user.ID)
		}
		if fmt.Sprint(listed) != fmt.Sprint(want) {
			t.Fatalf("following = %v, want %v", listed, want)
		}
		var profile struct {
			FollowingCount int `json:"following_count"`
		}
		callFollowAPI(t, e, db, me, http.MethodGet, "me", &profile)
		if profile.FollowingCount != len(want) {
			t.Fatalf("following count = %d, want %d", profile.FollowingCount, len(want))
		}
	}

	callFollowAPI(t, e, db, me, http.MethodPost, b.String()+"/follow", &struct{}{})
	requireFollowing(b.String())

	callFollowAPI(t, e, db, me, http.MethodDelete, b.String()+"/follow", &struct{}{})
	requireFollowing()
}

func TestFollowListPagesOverHTTPIntegration(t *testing.T) {
	db, users := openFollowAPIDB(t, "me", "b", "c", "d")
	e := newFollowAPI(t, db)
	for _, name := range []string{"b", "c", "d"} {
		callFollowAPI(t, e, db, users[name], http.MethodPost, users["me"].String()+"/follow", &struct{}{})
	}
	path := users["me"].String() + "/followers?limit=2"

	var first, second followListBody
	callFollowAPI(t, e, db, users["me"], http.MethodGet, path, &first)
	callFollowAPI(t, e, db, users["me"], http.MethodGet, path+"&cursor="+first.NextCursor, &second)

	if len(first.Users) != 2 || first.Users[0].ID != users["d"].String() || first.Users[1].ID != users["c"].String() {
		t.Fatalf("first page = %+v, want d and c", first)
	}
	if len(second.Users) != 1 || second.Users[0].ID != users["b"].String() || second.NextCursor != "" {
		t.Fatalf("second page = %+v, want only b and no cursor", second)
	}
}

func TestFollowListAcceptsAnyParsableCursorTimeOverHTTPIntegration(t *testing.T) {
	db, users := openFollowAPIDB(t, "me", "b")
	e := newFollowAPI(t, db)
	callFollowAPI(t, e, db, users["b"], http.MethodPost, users["me"].String()+"/follow", &struct{}{})
	if _, err := db.Exec(`UPDATE follows SET created_at = '2025-06-01T00:00:00Z'`); err != nil {
		t.Fatalf("set follow time: %v", err)
	}

	for _, tc := range []struct {
		followedAt string
		wantRows   int
	}{
		{"2025-06-01T15:00:00+16:00", 0}, // 2025-05-31T23:00:00Z
		{"2025-06-01T17:00:00+16:00", 1}, // 2025-06-01T01:00:00Z
		{"2025-05-31T07:00:00-16:00", 0}, // 2025-05-31T23:00:00Z
		{"2025-05-31T09:00:00-16:00", 1}, // 2025-06-01T01:00:00Z
		{"2025-06-01T23:59:00+23:59", 0}, // the same time as the row, with a smaller id
		{"0000-01-01T00:00:00+23:59", 0},
		{"9999-12-31T23:59:59-23:59", 1},
	} {
		cursor := url.QueryEscape(tc.followedAt + "_" + uuid.Nil.String())
		for _, path := range []string{
			users["me"].String() + "/followers?cursor=" + cursor,
			users["b"].String() + "/following?cursor=" + cursor,
		} {
			var list followListBody
			callFollowAPI(t, e, db, users["me"], http.MethodGet, path, &list)
			if len(list.Users) != tc.wantRows {
				t.Errorf("%s: got %d users, want %d", path, len(list.Users), tc.wantRows)
			}
		}
	}
}

// countingConnector counts the statements that are sent to the database.
type countingConnector struct {
	driver.Connector
	statements *atomic.Int64
}

func (c countingConnector) Connect(ctx context.Context) (driver.Conn, error) {
	conn, err := c.Connector.Connect(ctx)
	if err != nil {
		return nil, err
	}
	return countingConn{Conn: conn, statements: c.statements}, nil
}

// countingConn has only the basic methods of driver.Conn, so every statement goes through Prepare.
type countingConn struct {
	driver.Conn
	statements *atomic.Int64
}

func (c countingConn) Prepare(query string) (driver.Stmt, error) {
	c.statements.Add(1)
	return c.Conn.Prepare(query)
}

func TestFollowListReadsTheSameNumberOfQueriesForAnySizeIntegration(t *testing.T) {
	names := []string{"viewer", "one", "twenty"}
	for n := 1; n <= 20; n++ {
		names = append(names, fmt.Sprintf("p%02d", n))
	}
	db, users := openFollowAPIDB(t, names...)
	followEachOther := func(owner, name string) {
		t.Helper()
		if _, err := db.Exec(`INSERT INTO follows (follower_id, followee_id) VALUES ($1, $2), ($2, $1)`, users[owner], users[name]); err != nil {
			t.Fatalf("insert follows: %v", err)
		}
	}
	followEachOther("one", "p01")
	for _, name := range names[3:] {
		followEachOther("twenty", name)
	}
	connector, err := pq.NewConnector(os.Getenv("INTEGRATION_DATABASE_URL"))
	if err != nil {
		t.Fatalf("new connector: %v", err)
	}
	var statements atomic.Int64
	countingDB := sql.OpenDB(countingConnector{Connector: connector, statements: &statements})
	t.Cleanup(func() { countingDB.Close() })
	e := newFollowAPI(t, countingDB)

	for _, kind := range []string{"following", "followers"} {
		countStatements := func(owner string, wantUsers int) int64 {
			t.Helper()
			before := statements.Load()
			var list followListBody
			callFollowAPI(t, e, db, users["viewer"], http.MethodGet, users[owner].String()+"/"+kind, &list)
			if len(list.Users) != wantUsers {
				t.Fatalf("%s of %s has %d users, want %d", kind, owner, len(list.Users), wantUsers)
			}
			return statements.Load() - before
		}

		forOne, forTwenty := countStatements("one", 1), countStatements("twenty", 20)
		if forOne == 0 || forOne != forTwenty {
			t.Fatalf("%s: %d queries for 1 user and %d for 20 users, want the same", kind, forOne, forTwenty)
		}
	}
}
