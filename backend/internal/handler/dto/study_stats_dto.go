package dto

import "github.com/shout/ai-study-tool/backend/internal/domain"

// StudyStatsResponse は GET /users/me/study-stats の応答。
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
