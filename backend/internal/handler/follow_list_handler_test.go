package handler

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"

	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
	"github.com/shout/ai-study-tool/backend/internal/domain"
	"github.com/shout/ai-study-tool/backend/internal/middleware"
	"github.com/shout/ai-study-tool/backend/internal/usecase"
)

// followListRepository returns the same rows for both lists.
type followListRepository struct {
	domain.SocialRepository

	users []*domain.FollowListUser
}

func (r *followListRepository) ListFollowing(ctx context.Context, input domain.ListFollowsInput) ([]*domain.FollowListUser, error) {
	return r.users, nil
}

func (r *followListRepository) ListFollowers(ctx context.Context, input domain.ListFollowsInput) ([]*domain.FollowListUser, error) {
	return r.users, nil
}

var followListKinds = []string{"following", "followers"}

// requestFollowList calls one of the list endpoints with the real usecase.
func requestFollowList(t *testing.T, repo *followListRepository, users *stubUserUsecase, kind, userID, query string) (int, map[string]any) {
	t.Helper()
	handler := NewSocialHandler(usecase.NewSocialUsecase(repo), &stubSocialPostUsecase{}, users)
	rec := httptest.NewRecorder()
	c := echo.New().NewContext(httptest.NewRequest(http.MethodGet, "/users/"+userID+"/"+kind+query, nil), rec)
	c.Set(middleware.ContextFirebaseUIDKey, "firebase-uid-1")
	c.SetParamNames("id")
	c.SetParamValues(userID)

	list := handler.ListFollowing
	if kind == "followers" {
		list = handler.ListFollowers
	}
	if err := list(c); err != nil {
		var httpErr *echo.HTTPError
		if !errors.As(err, &httpErr) {
			t.Fatalf("expected echo.HTTPError, got %v", err)
		}
		return httpErr.Code, nil
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}
	return rec.Code, body
}

func TestFollowListReturnsAnEmptyArrayForNobody(t *testing.T) {
	for _, kind := range followListKinds {
		status, body := requestFollowList(t, &followListRepository{}, profileUserUsecase(uuid.New()), kind, uuid.NewString(), "")

		if status != http.StatusOK || !reflect.DeepEqual(body, map[string]any{"users": []any{}}) {
			t.Fatalf("%s: got %d %v, want 200 with an empty array and no cursor", kind, status, body)
		}
	}
}

func TestFollowListReturnsOnlyPublicFields(t *testing.T) {
	myID, otherID := uuid.New(), uuid.New()
	avatarURL := "https://example.com/bob.png"
	repo := &followListRepository{users: []*domain.FollowListUser{
		{ID: otherID.String(), Username: "bob", DisplayName: "Bob", AvatarURL: &avatarURL, IsFollowing: true},
		{ID: myID.String(), Username: "alice", DisplayName: "Alice"},
	}}
	want := map[string]any{"users": []any{
		map[string]any{
			"id": otherID.String(), "username": "bob", "display_name": "Bob", "avatar_url": avatarURL,
			"is_following": true, "is_me": false,
		},
		map[string]any{
			"id": myID.String(), "username": "alice", "display_name": "Alice",
			"is_following": false, "is_me": true,
		},
	}}

	for _, kind := range followListKinds {
		_, body := requestFollowList(t, repo, profileUserUsecase(myID), kind, uuid.NewString(), "")

		if !reflect.DeepEqual(body, want) {
			t.Fatalf("%s: got %v, want %v", kind, body, want)
		}
	}
}

func TestFollowListRejectsMalformedUserID(t *testing.T) {
	for _, kind := range followListKinds {
		status, _ := requestFollowList(t, &followListRepository{}, profileUserUsecase(uuid.New()), kind, "abc", "")

		if status != http.StatusBadRequest {
			t.Fatalf("%s: status = %d, want 400", kind, status)
		}
	}
}

func TestFollowListOfMissingUserReturns404(t *testing.T) {
	users := profileUserUsecase(uuid.New())
	users.getByID = func(ctx context.Context, id uuid.UUID) (*domain.User, error) {
		return nil, domain.ErrNotFound
	}
	for _, kind := range followListKinds {
		status, _ := requestFollowList(t, &followListRepository{}, users, kind, uuid.NewString(), "")

		if status != http.StatusNotFound {
			t.Fatalf("%s: status = %d, want 404", kind, status)
		}
	}
}

func TestFollowListRejectsBrokenCursor(t *testing.T) {
	for _, kind := range followListKinds {
		status, _ := requestFollowList(t, &followListRepository{}, profileUserUsecase(uuid.New()), kind, uuid.NewString(), "?cursor=abc")

		if status != http.StatusBadRequest {
			t.Fatalf("%s: status = %d, want 400", kind, status)
		}
	}
}
