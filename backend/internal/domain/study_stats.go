package domain

// StudyStats は、ユーザーが今日（日本時間）解いた問題の数と、続けて解いた日数を表す。
type StudyStats struct {
	TodaySolvedCount int
	StreakDays       int
}
