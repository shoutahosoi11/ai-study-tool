package usecase

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shout/ai-study-tool/backend/internal/domain"
)

type SocialUsecase struct {
	socialRepo domain.SocialRepository
}

func NewSocialUsecase(socialRepo domain.SocialRepository) *SocialUsecase {
	return &SocialUsecase{socialRepo: socialRepo}
}

func (u *SocialUsecase) Follow(ctx context.Context, followerID, followeeID string) error {
	if followerID == followeeID {
		return fmt.Errorf("validation: cannot follow yourself")
	}
	return u.socialRepo.Follow(ctx, followerID, followeeID)
}

func (u *SocialUsecase) Unfollow(ctx context.Context, followerID, followeeID string) error {
	if followerID == followeeID {
		return fmt.Errorf("validation: cannot unfollow yourself")
	}
	return u.socialRepo.Unfollow(ctx, followerID, followeeID)
}

func (u *SocialUsecase) Like(ctx context.Context, userID, postID string) error {
	return u.socialRepo.Like(ctx, userID, postID)
}

func (u *SocialUsecase) Unlike(ctx context.Context, userID, postID string) error {
	return u.socialRepo.Unlike(ctx, userID, postID)
}

func (u *SocialUsecase) Repost(ctx context.Context, userID, postID string) error {
	return u.socialRepo.Repost(ctx, userID, postID)
}

func (u *SocialUsecase) Unrepost(ctx context.Context, userID, postID string) error {
	return u.socialRepo.Unrepost(ctx, userID, postID)
}

func (u *SocialUsecase) CreateComment(ctx context.Context, comment *domain.Comment) (*domain.Comment, error) {
	content := strings.TrimSpace(comment.Content)
	if content == "" {
		return nil, fmt.Errorf("validation: content is required")
	}
	if len([]rune(content)) > 500 {
		return nil, fmt.Errorf("validation: content must be 500 characters or less")
	}

	comment.Content = content
	return u.socialRepo.CreateComment(ctx, comment)
}

func (u *SocialUsecase) ListComments(ctx context.Context, postID string, limit, offset int) ([]*domain.Comment, error) {
	if offset < 0 {
		offset = 0
	}

	return u.socialRepo.ListComments(ctx, domain.ListCommentsInput{
		PostID: postID,
		Limit:  clampSocialListLimit(limit),
		Offset: offset,
	})
}

func (u *SocialUsecase) GetFollowStats(ctx context.Context, viewerID, userID string) (*domain.FollowStats, error) {
	return u.socialRepo.GetFollowStats(ctx, viewerID, userID)
}

func (u *SocialUsecase) ListFollowing(ctx context.Context, viewerID, userID, cursor string, limit int) (*domain.FollowListPage, error) {
	return readFollowListPage(ctx, u.socialRepo.ListFollowing, viewerID, userID, cursor, limit)
}

func (u *SocialUsecase) ListFollowers(ctx context.Context, viewerID, userID, cursor string, limit int) (*domain.FollowListPage, error) {
	return readFollowListPage(ctx, u.socialRepo.ListFollowers, viewerID, userID, cursor, limit)
}

func readFollowListPage(
	ctx context.Context,
	listFollows func(ctx context.Context, input domain.ListFollowsInput) ([]*domain.FollowListUser, error),
	viewerID, userID, cursor string,
	limit int,
) (*domain.FollowListPage, error) {
	after, err := parseFollowListCursor(cursor)
	if err != nil {
		return nil, err
	}

	limit = clampSocialListLimit(limit)
	// 続きがあるかを知るために、1件多く読む。
	users, err := listFollows(ctx, domain.ListFollowsInput{
		ViewerID: viewerID,
		UserID:   userID,
		After:    after,
		Limit:    limit + 1,
	})
	if err != nil {
		return nil, err
	}
	if len(users) <= limit {
		return &domain.FollowListPage{Users: users}, nil
	}

	users = users[:limit]
	return &domain.FollowListPage{Users: users, NextCursor: formatFollowListCursor(users[limit-1])}, nil
}

// 目印は行の値そのものにする。その行のフォローが後で解除されても、続きの位置が決まる。
// DBのマイクロ秒を落とさないように、時刻は小数部まで書く。
func formatFollowListCursor(lastUser *domain.FollowListUser) string {
	return lastUser.FollowedAt.UTC().Format(time.RFC3339Nano) + "_" + lastUser.ID
}

func parseFollowListCursor(cursor string) (*domain.FollowListCursor, error) {
	if cursor == "" {
		return nil, nil
	}
	followedAtText, userIDText, _ := strings.Cut(cursor, "_")
	followedAt, err := time.Parse(time.RFC3339Nano, followedAtText)
	if err != nil {
		return nil, fmt.Errorf("validation: invalid cursor")
	}
	userID, err := uuid.Parse(userIDText)
	if err != nil {
		return nil, fmt.Errorf("validation: invalid cursor")
	}
	// DB は±16時間以上の時差を受け付けないので、UTC にそろえる。
	return &domain.FollowListCursor{FollowedAt: followedAt.UTC(), UserID: userID.String()}, nil
}

func clampSocialListLimit(limit int) int {
	if limit <= 0 {
		return 20
	}
	if limit > 50 {
		return 50
	}
	return limit
}
