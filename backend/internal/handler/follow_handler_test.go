package handler

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
	"github.com/shout/ai-study-tool/backend/internal/domain"
	"github.com/shout/ai-study-tool/backend/internal/middleware"
	"github.com/shout/ai-study-tool/backend/internal/usecase"
)

type recordingFollowRepository struct {
	domain.SocialRepository

	err   error
	calls int
}

func (r *recordingFollowRepository) Follow(ctx context.Context, followerID, followeeID string) error {
	r.calls++
	return r.err
}

func (r *recordingFollowRepository) Unfollow(ctx context.Context, followerID, followeeID string) error {
	r.calls++
	return r.err
}

// callFollowHandler runs Follow or Unfollow with the real usecase and returns the HTTP status.
func callFollowHandler(t *testing.T, method string, repo *recordingFollowRepository, myID uuid.UUID, targetID string) int {
	t.Helper()
	handler := NewSocialHandler(usecase.NewSocialUsecase(repo), &stubSocialPostUsecase{}, questionHandlerUserUsecase(myID))
	rec := httptest.NewRecorder()
	c := echo.New().NewContext(httptest.NewRequest(method, "/users/"+targetID+"/follow", nil), rec)
	c.Set(middleware.ContextFirebaseUIDKey, "firebase-uid-1")
	c.SetParamNames("id")
	c.SetParamValues(targetID)

	action := handler.Follow
	if method == http.MethodDelete {
		action = handler.Unfollow
	}
	err := action(c)
	if err == nil {
		return rec.Code
	}
	var httpErr *echo.HTTPError
	if !errors.As(err, &httpErr) {
		t.Fatalf("expected echo.HTTPError, got %v", err)
	}
	return httpErr.Code
}

func TestFollowMissingUserReturns404(t *testing.T) {
	repo := &recordingFollowRepository{err: fmt.Errorf("social repo: follow insert: %w", domain.ErrNotFound)}

	status := callFollowHandler(t, http.MethodPost, repo, uuid.New(), uuid.NewString())

	if status != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", status)
	}
}

func TestFollowRejectsMyOwnIDWrittenInUpperCase(t *testing.T) {
	myID := uuid.MustParse("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee")

	for _, method := range []string{http.MethodPost, http.MethodDelete} {
		t.Run(method, func(t *testing.T) {
			repo := &recordingFollowRepository{}

			status := callFollowHandler(t, method, repo, myID, strings.ToUpper(myID.String()))

			if status != http.StatusBadRequest {
				t.Fatalf("status = %d, want 400", status)
			}
			if repo.calls != 0 {
				t.Fatalf("repository was called %d times, want 0", repo.calls)
			}
		})
	}
}
