package dto

import (
	"github.com/shout/ai-study-tool/backend/internal/domain"
)

type SignUpRequest struct {
	Username    string  `json:"username"`
	DisplayName string  `json:"display_name"`
	AvatarURL   *string `json:"avatar_url"`
	University  *string `json:"university"`
	Faculty     *string `json:"faculty"`
	Grade       *int16  `json:"grade"`
	Country     *string `json:"country"`
}

type UpdateProfileRequest struct {
	Username    string  `json:"username"`
	DisplayName string  `json:"display_name"`
	AvatarURL   *string `json:"avatar_url"`
	Bio         *string `json:"bio"`
	University  *string `json:"university"`
	Faculty     *string `json:"faculty"`
	Grade       *int16  `json:"grade"`
	Country     *string `json:"country"`
}

type PublicUserProfileResponse struct {
	ID          string  `json:"id"`
	Username    string  `json:"username"`
	DisplayName string  `json:"display_name"`
	AvatarURL   *string `json:"avatar_url,omitempty"`
	Bio         *string `json:"bio,omitempty"`
	University  *string `json:"university,omitempty"`
	Faculty     *string `json:"faculty,omitempty"`
	Grade       *int16  `json:"grade,omitempty"`
	Country     *string `json:"country,omitempty"`
}

type MeResponse struct {
	PublicUserProfileResponse
	Plan                 string `json:"plan"`
	DefaultQuestionCount int16  `json:"default_question_count"`
}

// MeProfileResponse is MeResponse with follow counts, returned only by GET /users/me.
type MeProfileResponse struct {
	MeResponse
	FollowerCount  int64 `json:"follower_count"`
	FollowingCount int64 `json:"following_count"`
}

// UserProfileResponse is the public profile returned by GET /users/:id.
type UserProfileResponse struct {
	PublicUserProfileResponse
	FollowerCount  int64 `json:"follower_count"`
	FollowingCount int64 `json:"following_count"`
	IsFollowing    bool  `json:"is_following"`
	IsMe           bool  `json:"is_me"`
}

type UpdateQuestionSettingsRequest struct {
	DefaultQuestionCount int16 `json:"default_question_count"`
}

func ToPublicUserProfileResponse(user *domain.User) PublicUserProfileResponse {
	return PublicUserProfileResponse{
		ID:          user.ID.String(),
		Username:    user.Username,
		DisplayName: user.DisplayName,
		AvatarURL:   user.AvatarURL,
		Bio:         user.Bio,
		University:  user.University,
		Faculty:     user.Faculty,
		Grade:       user.Grade,
		Country:     user.Country,
	}
}

func ToMeResponse(user *domain.User) MeResponse {
	return MeResponse{
		PublicUserProfileResponse: ToPublicUserProfileResponse(user),
		Plan:                      user.Plan,
		DefaultQuestionCount:      user.DefaultQuestionCount,
	}
}

func ToMeProfileResponse(user *domain.User, stats *domain.FollowStats) MeProfileResponse {
	return MeProfileResponse{
		MeResponse:     ToMeResponse(user),
		FollowerCount:  stats.FollowerCount,
		FollowingCount: stats.FollowingCount,
	}
}

func ToUserProfileResponse(user *domain.User, stats *domain.FollowStats, isMe bool) UserProfileResponse {
	return UserProfileResponse{
		PublicUserProfileResponse: ToPublicUserProfileResponse(user),
		FollowerCount:             stats.FollowerCount,
		FollowingCount:            stats.FollowingCount,
		IsFollowing:               stats.IsFollowing,
		IsMe:                      isMe,
	}
}
