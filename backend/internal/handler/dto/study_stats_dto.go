package dto

import "github.com/shout/ai-study-tool/backend/internal/domain"

// StudyStatsResponse is the response of GET /users/me/study-stats.
type StudyStatsResponse struct {
	TodaySolvedCount int `json:"today_solved_count"`
	StreakDays       int `json:"streak_days"`
}

func ToStudyStatsResponse(stats domain.StudyStats) StudyStatsResponse {
	return StudyStatsResponse{
		TodaySolvedCount: stats.TodaySolvedCount,
		StreakDays:       stats.StreakDays,
	}
}
