package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
	"github.com/shout/ai-study-tool/backend/internal/domain"
	"github.com/shout/ai-study-tool/backend/internal/middleware"
)

// stubFollowStats returns the stats only for the expected viewer and user.
type stubFollowStats struct {
	viewerID string
	userID   string
	stats    domain.FollowStats
}

func (s *stubFollowStats) GetFollowStats(ctx context.Context, viewerID, userID string) (*domain.FollowStats, error) {
	if viewerID != s.viewerID || userID != s.userID {
		return &domain.FollowStats{}, nil
	}
	return &s.stats, nil
}

func requestProfile(t *testing.T, handle func(echo.Context) error, userID string) map[string]any {
	t.Helper()
	e := echo.New()
	rec := httptest.NewRecorder()
	c := e.NewContext(httptest.NewRequest(http.MethodGet, "/users/"+userID, nil), rec)
	c.Set(middleware.ContextFirebaseUIDKey, "firebase-uid-1")
	c.SetParamNames("id")
	c.SetParamValues(userID)

	if err := handle(c); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}
	return body
}

func profileUserUsecase(viewerID uuid.UUID) *stubUserUsecase {
	userUsecase := questionHandlerUserUsecase(viewerID)
	userUsecase.getByID = func(ctx context.Context, id uuid.UUID) (*domain.User, error) {
		return &domain.User{ID: id, Username: "alice"}, nil
	}
	return userUsecase
}

func TestGetMeReturnsOwnFollowCounts(t *testing.T) {
	myID := uuid.New()
	stats := &stubFollowStats{
		viewerID: myID.String(),
		userID:   myID.String(),
		stats:    domain.FollowStats{FollowerCount: 3, FollowingCount: 2},
	}
	handler := NewUserHandler(profileUserUsecase(myID), nil, stats)

	body := requestProfile(t, handler.GetMe, "me")

	if body["follower_count"] != float64(3) || body["following_count"] != float64(2) {
		t.Fatalf("unexpected counts: %v", body)
	}
	if _, ok := body["default_question_count"]; !ok {
		t.Fatalf("own settings are missing: %v", body)
	}
}

func TestGetUserReturnsFollowStatsOfTargetSeenByViewer(t *testing.T) {
	viewerID := uuid.New()
	targetID := uuid.New()
	stats := &stubFollowStats{
		viewerID: viewerID.String(),
		userID:   targetID.String(),
		stats:    domain.FollowStats{FollowerCount: 3, FollowingCount: 2, IsFollowing: true},
	}
	handler := NewUserHandler(profileUserUsecase(viewerID), nil, stats)

	body := requestProfile(t, handler.GetUser, targetID.String())

	if body["follower_count"] != float64(3) || body["following_count"] != float64(2) {
		t.Fatalf("unexpected counts: %v", body)
	}
	if body["is_following"] != true || body["is_me"] != false {
		t.Fatalf("unexpected relation: %v", body)
	}
}

func TestGetUserMarksOwnProfile(t *testing.T) {
	myID := uuid.New()
	handler := NewUserHandler(profileUserUsecase(myID), nil, &stubFollowStats{})

	body := requestProfile(t, handler.GetUser, myID.String())

	if body["is_me"] != true || body["is_following"] != false {
		t.Fatalf("unexpected relation: %v", body)
	}
}
