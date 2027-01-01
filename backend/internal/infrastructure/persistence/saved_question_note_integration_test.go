package persistence_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"firebase.google.com/go/v4/auth"
	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
	"github.com/lib/pq"
	"github.com/shout/ai-study-tool/backend/internal/di"
	"github.com/shout/ai-study-tool/backend/internal/domain"
	"github.com/shout/ai-study-tool/backend/internal/handler"
	"github.com/shout/ai-study-tool/backend/internal/handler/dto"
	"github.com/shout/ai-study-tool/backend/internal/infrastructure/persistence"
	"github.com/shout/ai-study-tool/backend/internal/middleware"
	postgresrepo "github.com/shout/ai-study-tool/backend/internal/repository/postgres"
	"github.com/shout/ai-study-tool/backend/internal/router"
	"github.com/shout/ai-study-tool/backend/internal/usecase"
)

func TestIntegrationConcurrentNoteUpdatesKeepOnlyOne(t *testing.T) {
	app := newSavedQuestionApp(t)
	me := app.insertUser(t, "me")
	questionID := app.insertQuestion(t, me.id)
	app.saveQuestion(t, me.id, questionID, "original", time.Now())

	// Hold the row so that both requests reach their write before either one finishes.
	tx, err := app.db.Begin()
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`SELECT 1 FROM saved_questions WHERE user_id = $1 FOR UPDATE`, me.id); err != nil {
		t.Fatalf("lock row: %v", err)
	}

	notes := []string{"A", "B"}
	responses := make([]chan *httptest.ResponseRecorder, len(notes))
	for i, note := range notes {
		responses[i] = make(chan *httptest.ResponseRecorder, 1)
		go func() {
			responses[i] <- app.updateNote(me.token, questionID.String(), note, "original")
		}()
	}
	app.waitForBlockedQueries(t, len(notes))
	if err := tx.Commit(); err != nil {
		t.Fatalf("commit: %v", err)
	}

	statuses := make([]int, 0, len(notes))
	var savedNote string
	for i, note := range notes {
		response := <-responses[i]
		statuses = append(statuses, response.Code)
		if response.Code == http.StatusOK {
			savedNote = note
		}
	}
	slices.Sort(statuses)
	if !slices.Equal(statuses, []int{http.StatusOK, http.StatusConflict}) {
		t.Fatalf("statuses = %v, want one 200 and one 409", statuses)
	}
	if got := app.readNote(t, me.id, questionID); got != savedNote {
		t.Fatalf("note = %q, want the note of the successful request %q", got, savedNote)
	}
}

func TestIntegrationUpdateNoteOnSavedQuestionOfAnotherUser(t *testing.T) {
	app := newSavedQuestionApp(t)
	me := app.insertUser(t, "me")
	creator := app.insertUser(t, "creator")
	questionID := app.insertQuestion(t, creator.id)
	otherQuestionID := app.insertQuestion(t, creator.id)
	app.saveQuestion(t, me.id, questionID, "古い", time.Now())
	app.saveQuestion(t, creator.id, questionID, "作成者のメモ", time.Now())
	app.saveQuestion(t, me.id, otherQuestionID, "古い", time.Now())

	response := app.updateNote(me.token, questionID.String(), " 新しい ", "古い")

	assertJSONResponse(t, response, http.StatusOK,
		dto.UpdateSavedQuestionNoteResponse{QuestionID: questionID.String(), Note: "新しい"})
	app.assertNote(t, me.id, questionID, "新しい")
	app.assertNote(t, creator.id, questionID, "作成者のメモ")
	app.assertNote(t, me.id, otherQuestionID, "古い")
}

func TestIntegrationUpdateNoteOnUnsavedQuestion(t *testing.T) {
	app := newSavedQuestionApp(t)
	me := app.insertUser(t, "me")
	other := app.insertUser(t, "other")
	questionID := app.insertQuestion(t, me.id)
	app.saveQuestion(t, other.id, questionID, "他人のメモ", time.Now())
	app.saveQuestion(t, me.id, app.insertQuestion(t, me.id), "別の問題のメモ", time.Now())

	response := app.updateNote(me.token, questionID.String(), "新しい", "他人のメモ")

	if response.Code != http.StatusNotFound {
		t.Errorf("status = %d, want 404", response.Code)
	}
	if strings.Contains(response.Body.String(), "他人のメモ") {
		t.Errorf("response leaks the note of another user: %s", response.Body)
	}
	var mySaves int
	if err := app.db.QueryRow(`SELECT count(*) FROM saved_questions WHERE user_id = $1`, me.id).Scan(&mySaves); err != nil {
		t.Fatalf("count saves: %v", err)
	}
	if mySaves != 1 {
		t.Errorf("my saved questions = %d, want 1", mySaves)
	}
	app.assertNote(t, other.id, questionID, "他人のメモ")
}

func TestIntegrationUpdateNoteChangedElsewhere(t *testing.T) {
	app := newSavedQuestionApp(t)
	me := app.insertUser(t, "me")
	questionID := app.insertQuestion(t, me.id)
	app.saveQuestion(t, me.id, questionID, "別", time.Now())

	response := app.updateNote(me.token, questionID.String(), "B", "元")

	assertJSONResponse(t, response, http.StatusConflict,
		dto.SavedQuestionNoteConflictResponse{Message: "saved question note was changed elsewhere", CurrentNote: "別"})
	app.assertNote(t, me.id, questionID, "別")
}

func TestIntegrationUpdateNoteKeepsSavedDateAndOrder(t *testing.T) {
	app := newSavedQuestionApp(t)
	me := app.insertUser(t, "me")
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	var oldestID uuid.UUID
	for day := range 3 {
		questionID := app.insertQuestion(t, me.id)
		app.saveQuestion(t, me.id, questionID, "古い", start.AddDate(0, 0, day))
		if day == 0 {
			oldestID = questionID
		}
	}
	before := app.listSaved(t, me.token, "")

	response := app.updateNote(me.token, oldestID.String(), "新しい", "古い")

	if response.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200: %s", response.Code, response.Body)
	}
	after := app.listSaved(t, me.token, "")
	sameIDAndDate := func(a, b dto.SavedQuestionResponse) bool { return a.ID == b.ID && a.SavedAt.Equal(b.SavedAt) }
	if len(after) != 3 || !slices.EqualFunc(before, after, sameIDAndDate) {
		t.Errorf("order or saved_at changed: before %+v, after %+v", before, after)
	}
}

func TestIntegrationUpdateNoteWithBlankTextRemovesNote(t *testing.T) {
	app := newSavedQuestionApp(t)
	me := app.insertUser(t, "me")
	questionID := app.insertQuestion(t, me.id)
	app.saveQuestion(t, me.id, questionID, "古い", time.Now())

	response := app.updateNote(me.token, questionID.String(), " 　\n", "古い")

	if response.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200: %s", response.Code, response.Body)
	}
	list := app.listSaved(t, me.token, "")
	if len(list) != 1 || list[0].ID != questionID.String() || list[0].Note != "" {
		t.Errorf("saved list = %+v, want the question with an empty note", list)
	}
}

func TestIntegrationUpdateNoteRejectsTooLongNote(t *testing.T) {
	app := newSavedQuestionApp(t)
	me := app.insertUser(t, "me")
	questionID := app.insertQuestion(t, me.id)
	app.saveQuestion(t, me.id, questionID, "古い", time.Now())

	response := app.updateNote(me.token, questionID.String(), strings.Repeat("あ", 501), "古い")

	if response.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400: %s", response.Code, response.Body)
	}
	app.assertNote(t, me.id, questionID, "古い")
}

func TestIntegrationUpdateNoteThatWasNeverWritten(t *testing.T) {
	app := newSavedQuestionApp(t)
	me := app.insertUser(t, "me")
	questionID := app.insertQuestion(t, me.id)
	app.saveQuestion(t, me.id, questionID, nil, time.Now())

	response := app.updateNote(me.token, questionID.String(), "追加", "")

	if response.Code != http.StatusOK {
		t.Errorf("status = %d, want 200: %s", response.Code, response.Body)
	}
	app.assertNote(t, me.id, questionID, "追加")
}

func TestIntegrationUpdateNoteShortensLongNote(t *testing.T) {
	app := newSavedQuestionApp(t)
	me := app.insertUser(t, "me")
	questionID := app.insertQuestion(t, me.id)
	longNote := strings.Repeat("あ", 2600)
	app.saveQuestion(t, me.id, questionID, longNote, time.Now())
	shortNote := strings.Repeat("い", 500)

	response := app.updateNote(me.token, questionID.String(), shortNote, longNote)

	if response.Code != http.StatusOK {
		t.Errorf("status = %d, want 200: %s", response.Code, response.Body)
	}
	app.assertNote(t, me.id, questionID, shortNote)
}

func TestIntegrationUpdateNoteRejectsInvalidQuestionID(t *testing.T) {
	app := newSavedQuestionApp(t)
	me := app.insertUser(t, "me")

	response := app.updateNote(me.token, "not-a-uuid", "新しい", "古い")

	if response.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400: %s", response.Code, response.Body)
	}
}

func TestIntegrationUpdateNoteRequiresQuestionWriteScope(t *testing.T) {
	app := newSavedQuestionApp(t)
	me := app.insertUser(t, "me")
	questionID := app.insertQuestion(t, me.id)
	app.saveQuestion(t, me.id, questionID, "古い", time.Now())
	token := domain.ExtensionTokenPrefix + "read-only"
	app.exec(t, `INSERT INTO extension_tokens (user_id, token_hash, scopes) VALUES ($1, $2, $3)`,
		me.id, domain.HashExtensionToken(token), pq.Array([]string{domain.ExtensionScopeQuestionRead}))

	response := app.updateNote(token, questionID.String(), "新しい", "古い")

	if response.Code != http.StatusForbidden {
		t.Errorf("status = %d, want 403: %s", response.Code, response.Body)
	}
	app.assertNote(t, me.id, questionID, "古い")
}

func TestIntegrationUpdateNoteAlreadyStored(t *testing.T) {
	app := newSavedQuestionApp(t)
	me := app.insertUser(t, "me")
	questionID := app.insertQuestion(t, me.id)
	app.saveQuestion(t, me.id, questionID, "新しい", time.Now())

	response := app.updateNote(me.token, questionID.String(), "新しい", "古い")

	assertJSONResponse(t, response, http.StatusOK,
		dto.UpdateSavedQuestionNoteResponse{QuestionID: questionID.String(), Note: "新しい"})
	app.assertNote(t, me.id, questionID, "新しい")
}

// save101Questions returns the ids of my saved questions, newest first.
// The newest is inserted first, so that only the saved date gives this order.
func save101Questions(t *testing.T, app *savedQuestionApp, me savedQuestionUser) []string {
	t.Helper()
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	newestFirst := make([]string, 101)
	for i := range newestFirst {
		questionID := app.insertQuestion(t, me.id)
		app.saveQuestion(t, me.id, questionID, "", start.Add(time.Duration(len(newestFirst)-i)*time.Minute))
		newestFirst[i] = questionID.String()
	}
	other := app.insertUser(t, "other")
	app.saveQuestion(t, other.id, app.insertQuestion(t, other.id), "", start)
	return newestFirst
}

func savedQuestionIDs(list []dto.SavedQuestionResponse) []string {
	ids := make([]string, len(list))
	for i, question := range list {
		ids[i] = question.ID
	}
	return ids
}

func TestIntegrationListSavedWithAllReturnsEveryOwnQuestion(t *testing.T) {
	app := newSavedQuestionApp(t)
	me := app.insertUser(t, "me")
	newestFirst := save101Questions(t, app, me)

	got := savedQuestionIDs(app.listSaved(t, me.token, "?all=true"))

	if !slices.Equal(got, newestFirst) {
		t.Errorf("got %d questions, want my %d questions, newest first", len(got), len(newestFirst))
	}
}

func TestIntegrationListSavedWithoutAllReturnsNewest100(t *testing.T) {
	app := newSavedQuestionApp(t)
	me := app.insertUser(t, "me")
	newestFirst := save101Questions(t, app, me)

	got := savedQuestionIDs(app.listSaved(t, me.token, ""))

	if !slices.Equal(got, newestFirst[:100]) {
		t.Errorf("got %d questions, want my newest 100", len(got))
	}
}

// Saves made before updated_at was added all have the same saved date.
func TestIntegrationListSavedOrdersEqualSavedDates(t *testing.T) {
	app := newSavedQuestionApp(t)
	me := app.insertUser(t, "me")
	savedAt := time.Date(2026, 1, 10, 0, 0, 0, 0, time.UTC)
	firstSavedAt := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	// Inserted from the oldest. The two with the same day are inserted larger id first.
	saves := []struct {
		id  string
		day int
	}{
		{"00000000-0000-0000-0000-000000000001", 0},
		{"00000000-0000-0000-0000-000000000002", 1},
		{"00000000-0000-0000-0000-000000000004", 2},
		{"00000000-0000-0000-0000-000000000003", 2},
		{"00000000-0000-0000-0000-000000000005", 3},
		{"00000000-0000-0000-0000-000000000006", 4},
	}
	for _, save := range saves {
		app.exec(t, `
INSERT INTO questions (id, user_id, source_type, question_type, body, correct_answer, explanation)
VALUES ($1, $2, 'kindle_book', 'multiple_choice', 'question', 'answer', 'explanation')`, save.id, me.id)
		app.exec(t, `INSERT INTO saved_questions (user_id, question_id, created_at, updated_at) VALUES ($1, $2, $3, $4)`,
			me.id, save.id, firstSavedAt.AddDate(0, 0, save.day), savedAt)
	}

	got := savedQuestionIDs(app.listSaved(t, me.token, ""))

	want := []string{saves[5].id, saves[4].id, saves[3].id, saves[2].id, saves[1].id, saves[0].id}
	if !slices.Equal(got, want) {
		t.Errorf("order = %v, want %v", got, want)
	}
}

func TestIntegrationListSavedQuestionWithoutExplanation(t *testing.T) {
	app := newSavedQuestionApp(t)
	me := app.insertUser(t, "me")
	questionID := app.insertQuestion(t, me.id)
	app.saveQuestion(t, me.id, questionID, "", time.Now())
	app.exec(t, `UPDATE questions SET explanation = NULL WHERE id = $1`, questionID)

	list := app.listSaved(t, me.token, "?all=true")

	if len(list) != 1 || list[0].ID != questionID.String() || list[0].Explanation != "" {
		t.Errorf("saved list = %+v, want the question with an empty explanation", list)
	}
}

// savedQuestionApp runs the real routes against a real database.
// Only the Firebase token check is replaced.
type savedQuestionApp struct {
	db   *sql.DB
	echo *echo.Echo
}

type savedQuestionUser struct {
	id    uuid.UUID
	token string
}

const savedQuestionSchema = "saved_question_it"

type bearerTokenAsUID struct{}

func (bearerTokenAsUID) VerifyIDTokenAndCheckRevoked(_ context.Context, idToken string) (*auth.Token, error) {
	return &auth.Token{UID: idToken}, nil
}

func newSavedQuestionApp(t *testing.T) *savedQuestionApp {
	t.Helper()
	databaseURL := os.Getenv("INTEGRATION_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("INTEGRATION_DATABASE_URL is not set")
	}
	db := openSavedQuestionDB(t, databaseURL)

	extensionAuth, err := middleware.NewExtensionAuthMiddleware(persistence.NewExtensionTokenRepository(db))
	if err != nil {
		t.Fatalf("extension auth: %v", err)
	}
	bearerAuth, err := middleware.NewFirebaseMiddleware(bearerTokenAsUID{})
	if err != nil {
		t.Fatalf("bearer auth: %v", err)
	}
	hybridAuth, err := middleware.NewHybridAuthMiddleware(
		&middleware.SessionAuthMiddleware{}, bearerAuth, extensionAuth, &middleware.CSRFMiddleware{}, "test",
	)
	if err != nil {
		t.Fatalf("hybrid auth: %v", err)
	}
	questionUsecase := usecase.NewQuestionUsecase(persistence.NewQuestionRepository(db), nil)
	userUsecase := usecase.NewUserUsecase(postgresrepo.NewUserRepository(db))

	e := echo.New()
	router.RegisterAPI(e, &di.Container{
		QuestionHandler:      handler.NewQuestionHandler(questionUsecase, nil, userUsecase, nil),
		HybridAuthMiddleware: hybridAuth,
	})

	return &savedQuestionApp{db: db, echo: e}
}

// openSavedQuestionDB applies every migration into its own schema so that the
// tables left by other integration tests do not matter.
// public stays on the search path because the other tests share pgcrypto there.
func openSavedQuestionDB(t *testing.T, databaseURL string) *sql.DB {
	t.Helper()
	parsed, err := url.Parse(databaseURL)
	if err != nil {
		t.Fatalf("parse database url: %v", err)
	}
	query := parsed.Query()
	query.Set("search_path", savedQuestionSchema+",public")
	parsed.RawQuery = query.Encode()

	db, err := sql.Open("postgres", parsed.String())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { db.Close() })
	dropSchema := `DROP SCHEMA IF EXISTS ` + savedQuestionSchema + ` CASCADE`
	if _, err := db.Exec(dropSchema + `;
CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA public;
CREATE SCHEMA ` + savedQuestionSchema); err != nil {
		t.Fatalf("reset schema: %v", err)
	}
	t.Cleanup(func() {
		if _, err := db.Exec(dropSchema); err != nil {
			t.Errorf("drop schema: %v", err)
		}
	})

	files, err := filepath.Glob(filepath.Join("..", "..", "..", "db", "migrations", "*.sql"))
	if err != nil || len(files) == 0 {
		t.Fatalf("list migrations: %v", err)
	}
	for _, file := range files {
		migration, err := os.ReadFile(file)
		if err != nil {
			t.Fatalf("read migration %s: %v", file, err)
		}
		if _, err := db.Exec(string(migration)); err != nil {
			t.Fatalf("apply migration %s: %v", file, err)
		}
	}
	return db
}

func (app *savedQuestionApp) exec(t *testing.T, query string, args ...any) {
	t.Helper()
	if _, err := app.db.Exec(query, args...); err != nil {
		t.Fatalf("exec %q: %v", query, err)
	}
}

func (app *savedQuestionApp) insertUser(t *testing.T, name string) savedQuestionUser {
	t.Helper()
	user := savedQuestionUser{id: uuid.New(), token: "uid-" + name}
	app.exec(t, `INSERT INTO users (id, firebase_uid, username, display_name) VALUES ($1, $2, $3, $3)`,
		user.id, user.token, name)
	return user
}

func (app *savedQuestionApp) insertQuestion(t *testing.T, creatorID uuid.UUID) uuid.UUID {
	t.Helper()
	questionID := uuid.New()
	app.exec(t, `
INSERT INTO questions (id, user_id, source_type, question_type, body, correct_answer, explanation)
VALUES ($1, $2, 'kindle_book', 'multiple_choice', 'question', 'answer', 'explanation')`,
		questionID, creatorID)
	return questionID
}

// saveQuestion stores note as it is. A nil note is stored as NULL.
func (app *savedQuestionApp) saveQuestion(t *testing.T, userID, questionID uuid.UUID, note any, savedAt time.Time) {
	t.Helper()
	app.exec(t, `INSERT INTO saved_questions (user_id, question_id, note, updated_at) VALUES ($1, $2, $3, $4)`,
		userID, questionID, note, savedAt)
}

func (app *savedQuestionApp) readNote(t *testing.T, userID, questionID uuid.UUID) string {
	t.Helper()
	var note string
	if err := app.db.QueryRow(`SELECT COALESCE(note, '') FROM saved_questions WHERE user_id = $1 AND question_id = $2`,
		userID, questionID).Scan(&note); err != nil {
		t.Fatalf("read note: %v", err)
	}
	return note
}

func (app *savedQuestionApp) assertNote(t *testing.T, userID, questionID uuid.UUID, want string) {
	t.Helper()
	if got := app.readNote(t, userID, questionID); got != want {
		t.Errorf("note = %q, want %q", got, want)
	}
}

func (app *savedQuestionApp) listSaved(t *testing.T, token, query string) []dto.SavedQuestionResponse {
	t.Helper()
	response := app.request(http.MethodGet, "/questions/saved"+query, token, "")
	if response.Code != http.StatusOK {
		t.Fatalf("list saved status = %d: %s", response.Code, response.Body)
	}
	var list []dto.SavedQuestionResponse
	if err := json.Unmarshal(response.Body.Bytes(), &list); err != nil {
		t.Fatalf("decode saved list: %v", err)
	}
	return list
}

func assertJSONResponse[T comparable](t *testing.T, response *httptest.ResponseRecorder, wantStatus int, wantBody T) {
	t.Helper()
	if response.Code != wantStatus {
		t.Fatalf("status = %d, want %d: %s", response.Code, wantStatus, response.Body)
	}
	var body T
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body != wantBody {
		t.Errorf("body = %+v, want %+v", body, wantBody)
	}
}

func (app *savedQuestionApp) waitForBlockedQueries(t *testing.T, want int) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		var blocked int
		if err := app.db.QueryRow(`
SELECT count(*) FROM pg_stat_activity
WHERE datname = current_database() AND wait_event_type = 'Lock'`).Scan(&blocked); err != nil {
			t.Fatalf("count blocked queries: %v", err)
		}
		if blocked == want {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("blocked queries = %d, want %d", blocked, want)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func (app *savedQuestionApp) request(method, path, token, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, "/api/v1"+path, strings.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.Header.Set(echo.HeaderAuthorization, "Bearer "+token)
	rec := httptest.NewRecorder()
	app.echo.ServeHTTP(rec, req)
	return rec
}

func (app *savedQuestionApp) updateNote(token, questionID, note, originalNote string) *httptest.ResponseRecorder {
	// Marshalling two strings cannot fail.
	body, _ := json.Marshal(dto.UpdateSavedQuestionNoteRequest{Note: note, OriginalNote: originalNote})
	return app.request(http.MethodPut, "/questions/"+questionID+"/note", token, string(body))
}
