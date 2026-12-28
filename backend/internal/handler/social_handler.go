package handler

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"

	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
	"github.com/shout/ai-study-tool/backend/internal/domain"
	"github.com/shout/ai-study-tool/backend/internal/handler/dto"
	"github.com/shout/ai-study-tool/backend/internal/usecase"
)

type SocialHandler struct {
	socialUsecase SocialUsecase
	postUsecase   SocialPostUsecase
	userUsecase   usecase.UserUsecaseInterface
}

type SocialUsecase interface {
	Follow(ctx context.Context, followerID, followingID string) error
	Unfollow(ctx context.Context, followerID, followingID string) error
	Like(ctx context.Context, userID, postID string) error
	Unlike(ctx context.Context, userID, postID string) error
	Repost(ctx context.Context, userID, postID string) error
	Unrepost(ctx context.Context, userID, postID string) error
	CreateComment(ctx context.Context, comment *domain.Comment) (*domain.Comment, error)
	ListComments(ctx context.Context, postID string, limit, offset int) ([]*domain.Comment, error)
	ListFollowing(ctx context.Context, viewerID, userID, cursor string, limit int) (*domain.FollowListPage, error)
	ListFollowers(ctx context.Context, viewerID, userID, cursor string, limit int) (*domain.FollowListPage, error)
}

type SocialPostUsecase interface {
	EnsureVisible(ctx context.Context, viewerID, postID uuid.UUID) error
}

func NewSocialHandler(socialUsecase SocialUsecase, postUsecase SocialPostUsecase, userUsecase usecase.UserUsecaseInterface) *SocialHandler {
	return &SocialHandler{socialUsecase: socialUsecase, postUsecase: postUsecase, userUsecase: userUsecase}
}

func (h *SocialHandler) currentUserID(c echo.Context) (string, error) {
	user, err := resolveCurrentUser(c, h.userUsecase, "social")
	if err != nil {
		return "", err
	}
	return user.ID.String(), nil
}

func (h *SocialHandler) ensureVisiblePost(c echo.Context, postID string) (string, error) {
	userID, err := h.currentUserID(c)
	if err != nil {
		return "", err
	}

	viewerID, err := uuid.Parse(userID)
	if err != nil {
		return "", echo.NewHTTPError(http.StatusInternalServerError, "internal server error")
	}

	postUUID, err := uuid.Parse(postID)
	if err != nil {
		return "", echo.NewHTTPError(http.StatusBadRequest, "post id is required")
	}

	if err := h.postUsecase.EnsureVisible(c.Request().Context(), viewerID, postUUID); err != nil {
		return "", echo.NewHTTPError(http.StatusNotFound, "post not found")
	}

	return userID, nil
}

func (h *SocialHandler) Follow(c echo.Context) error {
	userID, err := h.currentUserID(c)
	if err != nil {
		return err
	}
	targetID := c.Param("id")
	if targetID == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "user id is required")
	}
	targetUUID, err := uuid.Parse(targetID)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid user id")
	}
	// 大文字などの表記でも自分と判定できるように、正規の形で渡す。
	if err := h.socialUsecase.Follow(c.Request().Context(), userID, targetUUID.String()); err != nil {
		return h.socialError("follow", err)
	}
	return c.JSON(http.StatusOK, map[string]string{"status": "followed"})
}

func (h *SocialHandler) Unfollow(c echo.Context) error {
	userID, err := h.currentUserID(c)
	if err != nil {
		return err
	}
	targetID := c.Param("id")
	if targetID == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "user id is required")
	}
	targetUUID, err := uuid.Parse(targetID)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid user id")
	}
	// 大文字などの表記でも自分と判定できるように、正規の形で渡す。
	if err := h.socialUsecase.Unfollow(c.Request().Context(), userID, targetUUID.String()); err != nil {
		return h.socialError("unfollow", err)
	}
	return c.JSON(http.StatusOK, map[string]string{"status": "unfollowed"})
}

func (h *SocialHandler) ListFollowing(c echo.Context) error {
	return h.respondFollowList(c, h.socialUsecase.ListFollowing)
}

func (h *SocialHandler) ListFollowers(c echo.Context) error {
	return h.respondFollowList(c, h.socialUsecase.ListFollowers)
}

func (h *SocialHandler) respondFollowList(
	c echo.Context,
	listFollows func(ctx context.Context, viewerID, userID, cursor string, limit int) (*domain.FollowListPage, error),
) error {
	viewerID, err := h.currentUserID(c)
	if err != nil {
		return err
	}
	userID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid user id")
	}
	// いない人の一覧を、0人の一覧と区別する。
	if _, err := h.userUsecase.GetByID(c.Request().Context(), userID); err != nil {
		return h.socialError("list_follows", err)
	}

	limit, _ := strconv.Atoi(c.QueryParam("limit"))

	page, err := listFollows(c.Request().Context(), viewerID, userID.String(), c.QueryParam("cursor"), limit)
	if err != nil {
		return h.socialError("list_follows", err)
	}

	users := make([]dto.FollowListUserResponse, 0, len(page.Users))
	for _, user := range page.Users {
		users = append(users, dto.FollowListUserResponse{
			ID:          user.ID,
			Username:    user.Username,
			DisplayName: user.DisplayName,
			AvatarURL:   user.AvatarURL,
			IsFollowing: user.IsFollowing,
			IsMe:        user.ID == viewerID,
		})
	}

	return c.JSON(http.StatusOK, dto.FollowListResponse{Users: users, NextCursor: page.NextCursor})
}

func (h *SocialHandler) Like(c echo.Context) error {
	postID := c.Param("id")
	if postID == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "post id is required")
	}
	if _, err := uuid.Parse(postID); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid post id")
	}
	userID, err := h.ensureVisiblePost(c, postID)
	if err != nil {
		return err
	}
	if err := h.socialUsecase.Like(c.Request().Context(), userID, postID); err != nil {
		return h.socialError("like", err)
	}
	return c.JSON(http.StatusOK, map[string]string{"status": "liked"})
}

func (h *SocialHandler) Unlike(c echo.Context) error {
	postID := c.Param("id")
	if postID == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "post id is required")
	}
	if _, err := uuid.Parse(postID); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid post id")
	}
	userID, err := h.ensureVisiblePost(c, postID)
	if err != nil {
		return err
	}
	if err := h.socialUsecase.Unlike(c.Request().Context(), userID, postID); err != nil {
		return h.socialError("unlike", err)
	}
	return c.JSON(http.StatusOK, map[string]string{"status": "unliked"})
}

func (h *SocialHandler) Repost(c echo.Context) error {
	postID := c.Param("id")
	if postID == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "post id is required")
	}
	if _, err := uuid.Parse(postID); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid post id")
	}
	userID, err := h.ensureVisiblePost(c, postID)
	if err != nil {
		return err
	}
	if err := h.socialUsecase.Repost(c.Request().Context(), userID, postID); err != nil {
		return h.socialError("repost", err)
	}
	return c.JSON(http.StatusOK, map[string]string{"status": "reposted"})
}

func (h *SocialHandler) Unrepost(c echo.Context) error {
	postID := c.Param("id")
	if postID == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "post id is required")
	}
	if _, err := uuid.Parse(postID); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid post id")
	}
	userID, err := h.ensureVisiblePost(c, postID)
	if err != nil {
		return err
	}
	if err := h.socialUsecase.Unrepost(c.Request().Context(), userID, postID); err != nil {
		return h.socialError("unrepost", err)
	}
	return c.JSON(http.StatusOK, map[string]string{"status": "unreposted"})
}

func (h *SocialHandler) CreateComment(c echo.Context) error {
	postID := c.Param("id")
	if postID == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "post id is required")
	}
	userID, err := h.ensureVisiblePost(c, postID)
	if err != nil {
		return err
	}

	req := new(dto.CreateCommentRequest)
	if err := c.Bind(req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
	}

	comment, err := h.socialUsecase.CreateComment(c.Request().Context(), &domain.Comment{
		PostID:  postID,
		UserID:  userID,
		Content: req.Content,
	})
	if err != nil {
		return h.socialError("create_comment", err)
	}

	return c.JSON(http.StatusCreated, toCommentResponse(comment))
}

func (h *SocialHandler) ListComments(c echo.Context) error {
	postID := c.Param("id")
	if postID == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "post id is required")
	}
	if _, err := h.ensureVisiblePost(c, postID); err != nil {
		return err
	}

	limit, _ := strconv.Atoi(c.QueryParam("limit"))
	offset, _ := strconv.Atoi(c.QueryParam("offset"))

	comments, err := h.socialUsecase.ListComments(c.Request().Context(), postID, limit, offset)
	if err != nil {
		return h.socialError("list_comments", err)
	}

	responses := make([]dto.CommentResponse, 0, len(comments))
	for _, comment := range comments {
		responses = append(responses, toCommentResponse(comment))
	}

	return c.JSON(http.StatusOK, map[string]interface{}{
		"comments": responses,
		"limit":    limit,
		"offset":   offset,
	})
}

func (h *SocialHandler) socialError(operation string, err error) error {
	if errors.Is(err, domain.ErrNotFound) {
		return echo.NewHTTPError(http.StatusNotFound, "not found")
	}
	if strings.HasPrefix(err.Error(), "validation:") {
		return echo.NewHTTPError(http.StatusBadRequest, strings.TrimPrefix(err.Error(), "validation: "))
	}
	slog.Error("social_handler_error", "operation", operation, "error", err)
	return echo.NewHTTPError(http.StatusInternalServerError, "internal server error")
}

func toCommentResponse(comment *domain.Comment) dto.CommentResponse {
	return dto.CommentResponse{
		ID:          comment.ID,
		PostID:      comment.PostID,
		UserID:      comment.UserID,
		Username:    comment.Username,
		DisplayName: comment.DisplayName,
		AvatarURL:   comment.AvatarURL,
		Content:     comment.Content,
		CreatedAt:   comment.CreatedAt,
	}
}
