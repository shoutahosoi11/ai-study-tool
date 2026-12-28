package domain

import "context"

type ListCommentsInput struct {
	PostID string
	Limit  int
	Offset int
}

// ListFollowsInput reads the rows that come after the After row. A nil After reads from the newest follow.
type ListFollowsInput struct {
	ViewerID string
	UserID   string
	After    *FollowListCursor
	Limit    int
}

type SocialRepository interface {
	Follow(ctx context.Context, followerID, followeeID string) error
	Unfollow(ctx context.Context, followerID, followeeID string) error
	Like(ctx context.Context, userID, postID string) error
	Unlike(ctx context.Context, userID, postID string) error
	Repost(ctx context.Context, userID, postID string) error
	Unrepost(ctx context.Context, userID, postID string) error
	CreateComment(ctx context.Context, comment *Comment) (*Comment, error)
	ListComments(ctx context.Context, input ListCommentsInput) ([]*Comment, error)
	ListFollowing(ctx context.Context, input ListFollowsInput) ([]*FollowListUser, error)
	ListFollowers(ctx context.Context, input ListFollowsInput) ([]*FollowListUser, error)
	GetFollowStats(ctx context.Context, viewerID, userID string) (*FollowStats, error)
}
