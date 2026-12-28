package domain

import "time"

type Follow struct {
	FollowerID string
	FolloweeID string
	CreatedAt  time.Time
}

type Like struct {
	UserID    string
	PostID    string
	CreatedAt time.Time
}

type Repost struct {
	UserID    string
	PostID    string
	CreatedAt time.Time
}

type Comment struct {
	ID          string
	PostID      string
	UserID      string
	Username    string
	DisplayName string
	AvatarURL   *string
	Content     string
	CreatedAt   time.Time
}

// FollowStats is the follow information of one user as seen by a viewer.
type FollowStats struct {
	FollowerCount  int64
	FollowingCount int64
	IsFollowing    bool
}

// FollowListUser is one row of a following or follower list as seen by a viewer.
type FollowListUser struct {
	ID          string
	Username    string
	DisplayName string
	AvatarURL   *string
	IsFollowing bool
	FollowedAt  time.Time
}

// FollowListCursor is the position of a row in a follow list.
type FollowListCursor struct {
	FollowedAt time.Time
	UserID     string
}

// FollowListPage is one page of a follow list. NextCursor is empty on the last page.
type FollowListPage struct {
	Users      []*FollowListUser
	NextCursor string
}
