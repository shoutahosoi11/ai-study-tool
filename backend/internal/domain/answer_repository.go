package domain

import (
	"context"
	"time"
)

type AnswerUpsertInput struct {
	UserID     string
	QuestionID string
	UserAnswer string
	IsCorrect  bool
}

type AnswerRepository interface {
	Upsert(ctx context.Context, input AnswerUpsertInput) (*Answer, error)
	UpsertAndUpdateStats(ctx context.Context, input AnswerUpsertInput) (*Answer, error)
	GetStudyStats(ctx context.Context, userID string, now time.Time) (StudyStats, error)
}
