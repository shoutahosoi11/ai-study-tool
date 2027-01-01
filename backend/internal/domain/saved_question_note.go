package domain

import (
	"strings"
	"unicode/utf8"
)

// SavedQuestionNoteMaxLength is counted in characters after trimming.
const SavedQuestionNoteMaxLength = 500

// NormalizeSavedQuestionNote trims the note and rejects one that is too long.
func NormalizeSavedQuestionNote(note string) (string, error) {
	trimmed := strings.TrimSpace(note)
	if utf8.RuneCountInString(trimmed) > SavedQuestionNoteMaxLength {
		return "", ErrInvalidInput
	}
	return trimmed, nil
}
