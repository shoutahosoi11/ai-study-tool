package domain

import (
	"math/rand"
	"reflect"
	"strings"
	"testing"
	"testing/quick"
	"unicode/utf8"
)

// noteText is made of the characters that trimming and counting treat specially.
type noteText string

func (noteText) Generate(random *rand.Rand, _ int) reflect.Value {
	parts := []string{" ", "　", "\n", "a", "あ", "😀"}
	var text strings.Builder
	length := random.Intn(511)
	for range length {
		part := parts[random.Intn(len(parts))]
		// Keep spaces rare inside the text so that long notes stay long after trimming.
		if random.Intn(4) > 0 {
			part = parts[3+random.Intn(3)]
		}
		text.WriteString(part)
	}
	edge := parts[random.Intn(3)]
	return reflect.ValueOf(noteText(strings.Repeat(edge, random.Intn(3)) + text.String() + strings.Repeat(edge, random.Intn(3))))
}

func TestNormalizedNoteIsTrimmedShortAndStable(t *testing.T) {
	property := func(input noteText) bool {
		note, err := NormalizeSavedQuestionNote(string(input))
		if err != nil {
			return true
		}
		again, err := NormalizeSavedQuestionNote(note)
		return err == nil && again == note &&
			strings.TrimSpace(note) == note &&
			utf8.RuneCountInString(note) <= SavedQuestionNoteMaxLength
	}

	if err := quick.Check(property, &quick.Config{MaxCount: 10000}); err != nil {
		t.Fatal(err)
	}
}

func TestNoteLengthIsCountedInCharactersAfterTrimming(t *testing.T) {
	cases := map[string]struct{ input, want string }{
		"500 characters with spaces around": {" " + strings.Repeat("あ", 500) + " ", strings.Repeat("あ", 500)},
		"500 emoji":                         {strings.Repeat("😀", 500), strings.Repeat("😀", 500)},
	}

	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			note, err := NormalizeSavedQuestionNote(tc.input)
			if err != nil || note != tc.want {
				t.Errorf("got %d characters and error %v", utf8.RuneCountInString(note), err)
			}
		})
	}
}
