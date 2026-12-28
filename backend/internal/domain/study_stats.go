package domain

// StudyStats holds how many questions a user answered today (Tokyo time) and for how many days in a row.
type StudyStats struct {
	TodaySolvedCount int
	StreakDays       int
}
