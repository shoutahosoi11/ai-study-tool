package handler

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
	"github.com/shout/ai-study-tool/backend/internal/domain"
	"github.com/shout/ai-study-tool/backend/internal/middleware"
)

type stubSocialUsecase struct {
	liked bool

	deleteCommentCalls [][]string
	deleteCommentErr   error
}

func (s *stubSocialUsecase) Follow(ctx context.Context, followerID, followingID string) error {
	return nil
}

func (s *stubSocialUsecase) Unfollow(ctx context.Context, followerID, followingID string) error {
	return nil
}

func (s *stubSocialUsecase) Like(ctx context.Context, userID, postID string) error {
	s.liked = true
	return nil
}

func (s *stubSocialUsecase) Unlike(ctx context.Context, userID, postID string) error {
	return nil
}

func (s *stubSocialUsecase) Repost(ctx context.Context, userID, postID string) error {
	return nil
}

func (s *stubSocialUsecase) Unrepost(ctx context.Context, userID, postID string) error {
	return nil
}

func (s *stubSocialUsecase) CreateComment(ctx context.Context, comment *domain.Comment) (*domain.Comment, error) {
	return comment, nil
}

func (s *stubSocialUsecase) DeleteComment(ctx context.Context, userID, postID, commentID string) error {
	s.deleteCommentCalls = append(s.deleteCommentCalls, []string{userID, postID, commentID})
	return s.deleteCommentErr
}

func (s *stubSocialUsecase) ListComments(ctx context.Context, postID string, limit, offset int) ([]*domain.Comment, error) {
	return nil, nil
}

type stubSocialPostUsecase struct {
	err error
}

func (s *stubSocialPostUsecase) EnsureVisible(ctx context.Context, viewerID, postID uuid.UUID) error {
	return s.err
}

func TestLikeRequiresVisiblePost(t *testing.T) {
	e := echo.New()
	userID := uuid.MustParse("11111111-2222-3333-4444-555555555555")
	postID := uuid.NewString()
	social := &stubSocialUsecase{}
	handler := NewSocialHandler(social, &stubSocialPostUsecase{err: domain.ErrNotFound}, questionHandlerUserUsecase(userID))

	req := httptest.NewRequest(http.MethodPost, "/posts/"+postID+"/like", nil)
	rec := httptest.NewRecorder()
	c := e.NewContext(req, rec)
	c.Set(middleware.ContextFirebaseUIDKey, "firebase-uid-1")
	c.SetParamNames("id")
	c.SetParamValues(postID)

	err := handler.Like(c)
	httpErr, ok := err.(*echo.HTTPError)
	if !ok {
		t.Fatalf("expected echo.HTTPError, got %T", err)
	}
	if httpErr.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", httpErr.Code)
	}
	if social.liked {
		t.Fatal("like should not be called when post is not visible")
	}
}

const deleteCommentUserID = "11111111-2222-3333-4444-555555555555"

func callDeleteComment(social *stubSocialUsecase, posts *stubSocialPostUsecase, postID, commentID string) (*httptest.ResponseRecorder, error) {
	handler := NewSocialHandler(social, posts, questionHandlerUserUsecase(uuid.MustParse(deleteCommentUserID)))

	req := httptest.NewRequest(http.MethodDelete, "/posts/"+postID+"/comments/"+commentID, nil)
	rec := httptest.NewRecorder()
	c := echo.New().NewContext(req, rec)
	c.Set(middleware.ContextFirebaseUIDKey, "firebase-uid-1")
	c.SetParamNames("id", "comment_id")
	c.SetParamValues(postID, commentID)

	return rec, handler.DeleteComment(c)
}

func TestDeleteCommentReturnsDeleted(t *testing.T) {
	social := &stubSocialUsecase{}
	postID, commentID := uuid.NewString(), uuid.NewString()

	rec, err := callDeleteComment(social, &stubSocialPostUsecase{}, postID, commentID)

	if err != nil {
		t.Fatalf("delete comment: %v", err)
	}
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	if body := strings.TrimSpace(rec.Body.String()); body != `{"status":"deleted"}` {
		t.Fatalf("unexpected body: %s", body)
	}
	want := [][]string{{deleteCommentUserID, postID, commentID}}
	if !reflect.DeepEqual(social.deleteCommentCalls, want) {
		t.Fatalf("usecase calls = %v, want %v", social.deleteCommentCalls, want)
	}
}

func requireHTTPError(t *testing.T, err error, wantCode int, wantMessage string) {
	t.Helper()
	httpErr, ok := err.(*echo.HTTPError)
	if !ok {
		t.Fatalf("expected echo.HTTPError, got %T (%v)", err, err)
	}
	if httpErr.Code != wantCode || httpErr.Message != wantMessage {
		t.Fatalf("got %d %q, want %d %q", httpErr.Code, httpErr.Message, wantCode, wantMessage)
	}
}

func TestDeleteCommentRejectsInvalidIDs(t *testing.T) {
	cases := []struct {
		name, postID, commentID, wantMessage string
	}{
		{name: "post id", postID: "bad", commentID: uuid.NewString(), wantMessage: "invalid post id"},
		{name: "comment id", postID: uuid.NewString(), commentID: "bad", wantMessage: "invalid comment id"},
		{name: "post id as urn", postID: "urn:uuid:" + uuid.NewString(), commentID: uuid.NewString(), wantMessage: "invalid post id"},
		{name: "comment id as urn", postID: uuid.NewString(), commentID: "urn:uuid:" + uuid.NewString(), wantMessage: "invalid comment id"},
		{name: "post id with extra characters", postID: "x" + uuid.NewString() + "x", commentID: uuid.NewString(), wantMessage: "invalid post id"},
		{name: "comment id with extra characters", postID: uuid.NewString(), commentID: "x" + uuid.NewString() + "x", wantMessage: "invalid comment id"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			social := &stubSocialUsecase{}

			_, err := callDeleteComment(social, &stubSocialPostUsecase{}, tc.postID, tc.commentID)

			requireHTTPError(t, err, http.StatusBadRequest, tc.wantMessage)
			if len(social.deleteCommentCalls) != 0 {
				t.Fatal("usecase should not be called for an invalid id")
			}
		})
	}
}

func TestDeleteCommentRequiresVisiblePost(t *testing.T) {
	social := &stubSocialUsecase{}

	_, err := callDeleteComment(social, &stubSocialPostUsecase{err: domain.ErrNotFound}, uuid.NewString(), uuid.NewString())

	requireHTTPError(t, err, http.StatusNotFound, "post not found")
	if len(social.deleteCommentCalls) != 0 {
		t.Fatal("usecase should not be called when post is not visible")
	}
}

func TestDeleteCommentMapsUsecaseErrors(t *testing.T) {
	cases := []struct {
		name        string
		err         error
		wantCode    int
		wantMessage string
	}{
		{name: "not found", err: domain.ErrNotFound, wantCode: http.StatusNotFound, wantMessage: "comment not found"},
		{name: "forbidden", err: domain.ErrForbidden, wantCode: http.StatusForbidden, wantMessage: "only your own comment can be deleted"},
		{name: "other", err: errors.New("database down"), wantCode: http.StatusInternalServerError, wantMessage: "internal server error"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			social := &stubSocialUsecase{deleteCommentErr: tc.err}

			_, err := callDeleteComment(social, &stubSocialPostUsecase{}, uuid.NewString(), uuid.NewString())

			requireHTTPError(t, err, tc.wantCode, tc.wantMessage)
		})
	}
}
