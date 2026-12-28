package persistence

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
	"github.com/lib/pq"
	"github.com/shout/ai-study-tool/backend/internal/domain"
	"github.com/shout/ai-study-tool/backend/internal/handler"
	"github.com/shout/ai-study-tool/backend/internal/middleware"
	"github.com/shout/ai-study-tool/backend/internal/repository/postgres"
	"github.com/shout/ai-study-tool/backend/internal/usecase"
)

const studyStatsSchema = "study_stats_test"

var studyStatsNow = jst(2026, 12, 28, 12, 0, 0)

func TestStudyStatsIntegration(t *testing.T) {
	db := openStudyStatsDB(t)
	defer db.Close()
	authorID := insertSocialQueueUser(t, db, "author")

	t.Run("S1 never solved", func(t *testing.T) {
		userID := insertSocialQueueUser(t, db, "solver")
		assertStudyStats(t, db, userID, studyStatsNow, 0, 0)
	})

	t.Run("S2 first day", func(t *testing.T) {
		userID := insertSocialQueueUser(t, db, "solver")
		solveAt(t, db, userID, insertStudyQuestion(t, db, authorID), jst(2026, 12, 28, 10, 0, 0), true)
		assertStudyStats(t, db, userID, studyStatsNow, 1, 1)
	})

	// solveOnDays saves one answer to a new question at each time, for a new user.
	solveOnDays := func(t *testing.T, isCorrect bool, times ...time.Time) uuid.UUID {
		t.Helper()
		userID := insertSocialQueueUser(t, db, "solver")
		for _, at := range times {
			solveAt(t, db, userID, insertStudyQuestion(t, db, authorID), at, isCorrect)
		}
		return userID
	}
	dec := func(day, hour int) time.Time { return jst(2026, 12, day, hour, 0, 0) }

	t.Run("S3 S4 streak until yesterday, then solve today", func(t *testing.T) {
		userID := solveOnDays(t, true, dec(26, 10), dec(27, 10))
		assertStudyStats(t, db, userID, studyStatsNow, 0, 2)

		solveAt(t, db, userID, insertStudyQuestion(t, db, authorID), dec(28, 11), true)
		assertStudyStats(t, db, userID, studyStatsNow, 1, 3)
	})

	for _, tt := range []struct {
		name             string
		isCorrect        bool
		solvedAt         []time.Time
		todaySolvedCount int
		streakDays       int
	}{
		{name: "S5 nothing today and yesterday", isCorrect: true, solvedAt: []time.Time{dec(25, 10), dec(26, 10)}},
		{name: "S6 one day gap", isCorrect: true, solvedAt: []time.Time{dec(25, 10), dec(26, 10), dec(28, 10)}, todaySolvedCount: 1, streakDays: 1},
		{name: "S7 three today and two yesterday", isCorrect: true, solvedAt: []time.Time{dec(27, 9), dec(27, 10), dec(28, 9), dec(28, 10), dec(28, 11)}, todaySolvedCount: 3, streakDays: 2},
		{name: "S8 only incorrect answers", isCorrect: false, solvedAt: []time.Time{dec(27, 10), dec(28, 10)}, todaySolvedCount: 1, streakDays: 2},
	} {
		t.Run(tt.name, func(t *testing.T) {
			userID := solveOnDays(t, tt.isCorrect, tt.solvedAt...)
			assertStudyStats(t, db, userID, studyStatsNow, tt.todaySolvedCount, tt.streakDays)
		})
	}

	justBeforeMidnight := jst(2026, 12, 27, 23, 59, 59).Add(999999 * time.Microsecond)
	midnight := jst(2026, 12, 28, 0, 0, 0)

	for _, tt := range []struct {
		name             string
		solvedAt         []time.Time
		now              time.Time
		todaySolvedCount int
		streakDays       int
		studyDay         string
	}{
		{name: "S9 last microsecond of yesterday", solvedAt: []time.Time{justBeforeMidnight}, now: studyStatsNow, streakDays: 1, studyDay: "2026-12-27"},
		{name: "S10 midnight is today", solvedAt: []time.Time{midnight}, now: studyStatsNow, todaySolvedCount: 1, streakDays: 1, studyDay: "2026-12-28"},
		{name: "S11 before midnight", solvedAt: []time.Time{dec(27, 10)}, now: jst(2026, 12, 27, 23, 59, 59), todaySolvedCount: 1, streakDays: 1},
		{name: "S11 after midnight", solvedAt: []time.Time{dec(27, 10)}, now: midnight, streakDays: 1},
		{name: "S12 UTC date differs from Tokyo date", solvedAt: []time.Time{dec(28, 8)}, now: dec(28, 10), todaySolvedCount: 1, streakDays: 1, studyDay: "2026-12-28"},
		{name: "S13 across years", solvedAt: []time.Time{jst(2026, 12, 31, 10, 0, 0), jst(2027, 1, 1, 10, 0, 0)}, now: jst(2027, 1, 1, 12, 0, 0), todaySolvedCount: 1, streakDays: 2},
		{name: "S14 across months", solvedAt: []time.Time{jst(2027, 2, 28, 10, 0, 0), jst(2027, 3, 1, 10, 0, 0)}, now: jst(2027, 3, 1, 12, 0, 0), todaySolvedCount: 1, streakDays: 2},
		{name: "S15 leap day missed", solvedAt: []time.Time{jst(2028, 2, 28, 10, 0, 0), jst(2028, 3, 1, 10, 0, 0)}, now: jst(2028, 3, 1, 12, 0, 0), todaySolvedCount: 1, streakDays: 1},
		{name: "midnight at the start of tomorrow is not today", solvedAt: []time.Time{jst(2026, 12, 29, 0, 0, 0)}, now: studyStatsNow, studyDay: "2026-12-29"},
		// The DB saved an answer on a day that the server clock has not reached yet.
		{name: "study day after now is left out of the streak", solvedAt: []time.Time{dec(27, 10), dec(28, 10), dec(29, 10)}, now: studyStatsNow, todaySolvedCount: 1, streakDays: 2},
	} {
		t.Run(tt.name, func(t *testing.T) {
			userID := solveOnDays(t, true, tt.solvedAt...)
			assertStudyStats(t, db, userID, tt.now, tt.todaySolvedCount, tt.streakDays)
			if tt.studyDay != "" {
				assertStudyDays(t, db, userID, tt.studyDay)
			}
		})
	}

	t.Run("S16 forty days in a row", func(t *testing.T) {
		var solvedAt []time.Time
		for daysAgo := 0; daysAgo < 40; daysAgo++ {
			solvedAt = append(solvedAt, dec(28, 10).AddDate(0, 0, -daysAgo))
		}
		userID := solveOnDays(t, true, solvedAt...)
		assertStudyStats(t, db, userID, studyStatsNow, 1, 40)
	})

	t.Run("S17 same question twice today", func(t *testing.T) {
		userID := insertSocialQueueUser(t, db, "solver")
		questionID := insertStudyQuestion(t, db, authorID)
		solveAt(t, db, userID, questionID, dec(28, 9), false)
		solveAt(t, db, userID, questionID, dec(28, 10), true)
		assertStudyStats(t, db, userID, studyStatsNow, 1, 1)
	})

	t.Run("S18 S19 solve one of yesterday's questions again", func(t *testing.T) {
		userID := insertSocialQueueUser(t, db, "solver")
		questionA := insertStudyQuestion(t, db, authorID)
		solveAt(t, db, userID, questionA, dec(27, 9), true)
		solveAt(t, db, userID, insertStudyQuestion(t, db, authorID), dec(27, 10), true)
		solveAt(t, db, userID, questionA, dec(28, 9), true)
		assertStudyStats(t, db, userID, studyStatsNow, 1, 2)
	})

	t.Run("S20 the only question of yesterday is solved again", func(t *testing.T) {
		userID := insertSocialQueueUser(t, db, "solver")
		questionA := insertStudyQuestion(t, db, authorID)
		solveAt(t, db, userID, questionA, dec(27, 9), true)
		solveAt(t, db, userID, questionA, dec(28, 9), true)
		assertStudyStats(t, db, userID, studyStatsNow, 1, 2)
	})

	t.Run("S21 same question every day", func(t *testing.T) {
		userID := insertSocialQueueUser(t, db, "solver")
		questionA := insertStudyQuestion(t, db, authorID)
		for day := 26; day <= 28; day++ {
			solveAt(t, db, userID, questionA, dec(day, 9), true)
		}
		assertStudyStats(t, db, userID, studyStatsNow, 1, 3)
	})

	// saveOldAnswer saves an answer as the server did before user_study_days existed.
	saveOldAnswer := func(t *testing.T, userID uuid.UUID, createdAt, updatedAt time.Time) {
		t.Helper()
		if _, err := db.Exec(`
INSERT INTO answers (user_id, question_id, user_answer, is_correct, created_at, updated_at)
VALUES ($1, $2, 'answer', TRUE, $3, $4)
`, userID, insertStudyQuestion(t, db, authorID), createdAt, updatedAt); err != nil {
			t.Fatalf("insert old answer: %v", err)
		}
	}
	copyOldAnswers := func(t *testing.T) {
		t.Helper()
		applySocialQueueMigration(t, db, "053_create_user_study_days.sql")
	}

	t.Run("S22 old answers without retries", func(t *testing.T) {
		userID := insertSocialQueueUser(t, db, "solver")
		saveOldAnswer(t, userID, dec(26, 10), dec(26, 10))
		saveOldAnswer(t, userID, dec(27, 10), dec(27, 10))
		copyOldAnswers(t)
		assertStudyStats(t, db, userID, studyStatsNow, 0, 2)
	})

	t.Run("S23 old answer retried on later days", func(t *testing.T) {
		userID := insertSocialQueueUser(t, db, "solver")
		saveOldAnswer(t, userID, dec(25, 10), dec(27, 10))
		copyOldAnswers(t)
		assertStudyDays(t, db, userID, "2026-12-25", "2026-12-27")
		assertStudyStats(t, db, userID, studyStatsNow, 0, 1)
	})

	t.Run("S37 old answers around Tokyo midnight", func(t *testing.T) {
		userID := insertSocialQueueUser(t, db, "solver")
		saveOldAnswer(t, userID, jst(2026, 12, 26, 23, 59, 59), jst(2026, 12, 26, 23, 59, 59))
		saveOldAnswer(t, userID, jst(2026, 12, 27, 0, 0, 0), jst(2026, 12, 27, 0, 0, 0))
		copyOldAnswers(t)
		assertStudyDays(t, db, userID, "2026-12-26", "2026-12-27")
	})

	t.Run("old answer creation time is copied as a Tokyo date", func(t *testing.T) {
		userID := insertSocialQueueUser(t, db, "solver")
		// 08:00 in Tokyo is still the day before in UTC.
		saveOldAnswer(t, userID, jst(2026, 12, 25, 8, 0, 0), dec(27, 10))
		copyOldAnswers(t)
		assertStudyDays(t, db, userID, "2026-12-25", "2026-12-27")
	})

	t.Run("S38 S39 copy twice", func(t *testing.T) {
		userID := insertSocialQueueUser(t, db, "solver")
		noAnswerUserID := insertSocialQueueUser(t, db, "noanswer")
		for hour := 9; hour <= 11; hour++ {
			saveOldAnswer(t, userID, dec(27, hour), dec(27, hour))
		}
		for range 2 {
			copyOldAnswers(t)
			assertStudyDays(t, db, userID, "2026-12-27")
			assertStudyDays(t, db, noAnswerUserID)
		}
	})

	for _, tt := range []struct {
		name             string
		sameQuestion     bool
		todaySolvedCount int
	}{
		{name: "S24 same question sent twice at once", sameQuestion: true, todaySolvedCount: 1},
		{name: "S25 two questions sent at once", sameQuestion: false, todaySolvedCount: 2},
	} {
		t.Run(tt.name, func(t *testing.T) {
			userID := insertSocialQueueUser(t, db, "solver")
			questionIDs := []uuid.UUID{insertStudyQuestion(t, db, authorID), insertStudyQuestion(t, db, authorID)}
			if tt.sameQuestion {
				questionIDs[1] = questionIDs[0]
			}
			// The delay makes both transactions start before either one commits.
			addTrigger(t, db, "answers", "BEFORE INSERT", "PERFORM pg_sleep(0.3); RETURN NEW;")
			setAnswerClock(t, db, dec(28, 10))
			defer clearAnswerClock(t, db)

			saveErrors := make(chan error, len(questionIDs))
			for _, questionID := range questionIDs {
				go func() { saveErrors <- saveAnswer(db, userID, questionID, true) }()
			}
			for range questionIDs {
				if err := <-saveErrors; err != nil {
					t.Fatalf("save answer: %v", err)
				}
			}

			assertStudyStats(t, db, userID, studyStatsNow, tt.todaySolvedCount, 1)
			assertStudyDays(t, db, userID, "2026-12-28")
		})
	}

	for _, tt := range []struct {
		name        string
		failedTable string
		failedEvent string
	}{
		{name: "S32 study day save fails", failedTable: "user_study_days", failedEvent: "BEFORE INSERT"},
		{name: "S33 answer save fails", failedTable: "answers", failedEvent: "BEFORE INSERT"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			userID := insertSocialQueueUser(t, db, "solver")
			questionID := insertStudyQuestion(t, db, authorID)
			addTrigger(t, db, tt.failedTable, tt.failedEvent, "RAISE EXCEPTION 'test failure';")

			response := callStudyAPI(t, db, userID, http.MethodPost, "/questions/"+questionID.String()+"/answer", `{"user_answer":"answer"}`)

			if response.Code != http.StatusInternalServerError {
				t.Fatalf("status = %d, want 500", response.Code)
			}
			assertRowCount(t, db, 0, `SELECT COUNT(*) FROM answers WHERE user_id = $1`, userID)
			assertStudyDays(t, db, userID)
			assertRowCount(t, db, 0, `SELECT answer_count FROM questions WHERE id = $1`, questionID)
		})
	}

	t.Run("S34 question count update fails on retry", func(t *testing.T) {
		userID := insertSocialQueueUser(t, db, "solver")
		questionID := insertStudyQuestion(t, db, authorID)
		solveAt(t, db, userID, questionID, dec(27, 10), true)
		addTrigger(t, db, "questions", "BEFORE UPDATE", "RAISE EXCEPTION 'test failure';")

		response := callStudyAPI(t, db, userID, http.MethodPost, "/questions/"+questionID.String()+"/answer", `{"user_answer":"retry"}`)

		if response.Code != http.StatusInternalServerError {
			t.Fatalf("status = %d, want 500", response.Code)
		}
		assertRowCount(t, db, 1, `SELECT COUNT(*) FROM answers WHERE user_id = $1 AND user_answer = 'answer' AND updated_at = $2`, userID, dec(27, 10))
		assertStudyDays(t, db, userID, "2026-12-27")
	})

	t.Run("no study day is left when the answer commit fails", func(t *testing.T) {
		userID := insertSocialQueueUser(t, db, "solver")
		questionID := insertStudyQuestion(t, db, authorID)
		// A deferred constraint trigger runs at COMMIT, after every statement has succeeded.
		if _, err := db.Exec(`
CREATE FUNCTION test_commit_failure() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'test failure'; END $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER test_commit_failure AFTER INSERT ON answers
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION test_commit_failure();`); err != nil {
			t.Fatalf("add commit trigger: %v", err)
		}
		t.Cleanup(func() {
			if _, err := db.Exec(`DROP FUNCTION test_commit_failure() CASCADE`); err != nil {
				t.Errorf("drop commit trigger: %v", err)
			}
		})

		err := saveAnswer(db, userID, questionID, true)

		if err == nil || !strings.Contains(err.Error(), "answer repo: commit") {
			t.Fatalf("save answer error = %v, want commit failure", err)
		}
		assertRowCount(t, db, 0, `SELECT COUNT(*) FROM answers WHERE user_id = $1`, userID)
		assertStudyDays(t, db, userID)
	})

	t.Run("S35 second question later the same day", func(t *testing.T) {
		userID := solveOnDays(t, true, dec(28, 9), dec(28, 11))
		assertStudyDays(t, db, userID, "2026-12-28")
		assertStudyStats(t, db, userID, studyStatsNow, 2, 1)
	})

	t.Run("S36 study day follows the saved answer time", func(t *testing.T) {
		// The saved time is just before midnight, but the server clock is already later.
		userID := solveOnDays(t, true, jst(2026, 12, 27, 23, 59, 59))
		assertStudyDays(t, db, userID, "2026-12-27")
	})

	t.Run("S31 same number of database calls for 1 and 20 answers", func(t *testing.T) {
		countCalls := func(answerCount int) int {
			var solvedAt []time.Time
			for daysAgo := range answerCount {
				solvedAt = append(solvedAt, dec(28, 10).AddDate(0, 0, -daysAgo))
			}
			userID := solveOnDays(t, true, solvedAt...)

			countingDB, calls := openCountingDB(t)
			defer countingDB.Close()
			assertStudyStats(t, countingDB, userID, studyStatsNow, 1, answerCount)
			return *calls
		}

		one, twenty := countCalls(1), countCalls(20)
		if one == 0 || one != twenty {
			t.Fatalf("database calls: 1 answer = %d, 20 answers = %d", one, twenty)
		}
	})

	t.Run("S40 user deletes the account", func(t *testing.T) {
		userID := solveOnDays(t, true, dec(28, 10))
		otherUserID := solveOnDays(t, true, dec(28, 10))
		if err := postgres.NewUserAccountDeleter(db).DeleteByID(context.Background(), userID); err != nil {
			t.Fatalf("delete user: %v", err)
		}
		assertStudyDays(t, db, userID)
		assertStudyDays(t, db, otherUserID, "2026-12-28")
	})

	t.Run("S41 S42 question author deletes the account", func(t *testing.T) {
		leavingAuthorID := insertSocialQueueUser(t, db, "leaving")
		userID := insertSocialQueueUser(t, db, "solver")
		solveAt(t, db, userID, insertStudyQuestion(t, db, leavingAuthorID), dec(27, 10), true)
		solveAt(t, db, userID, insertStudyQuestion(t, db, leavingAuthorID), dec(28, 10), true)
		assertStudyStats(t, db, userID, studyStatsNow, 1, 2)

		if err := postgres.NewUserAccountDeleter(db).DeleteByID(context.Background(), leavingAuthorID); err != nil {
			t.Fatalf("delete author: %v", err)
		}
		assertStudyStats(t, db, userID, studyStatsNow, 0, 2)
	})

	t.Run("S26 S27 solver and author are counted separately", func(t *testing.T) {
		creatorID := insertSocialQueueUser(t, db, "creator")
		solverID := insertSocialQueueUser(t, db, "solver")
		solveAt(t, db, solverID, insertStudyQuestion(t, db, creatorID), dec(28, 10), true)
		assertStudyStats(t, db, creatorID, studyStatsNow, 0, 0)
		assertStudyStats(t, db, solverID, studyStatsNow, 1, 1)
	})

	t.Run("E1 answer then read study stats", func(t *testing.T) {
		userID := insertSocialQueueUser(t, db, "solver")
		questionID := insertStudyQuestion(t, db, authorID)
		assertResponse := func(response *httptest.ResponseRecorder, wantBody string) {
			t.Helper()
			if response.Code != http.StatusOK || strings.TrimSpace(response.Body.String()) != wantBody {
				t.Fatalf("response = %d %s, want 200 %s", response.Code, response.Body.String(), wantBody)
			}
		}

		assertResponse(callStudyAPI(t, db, userID, http.MethodGet, "/users/me/study-stats", ""), `{"today_solved_count":0,"streak_days":0}`)
		response := callStudyAPI(t, db, userID, http.MethodPost, "/questions/"+questionID.String()+"/answer", `{"user_answer":"answer"}`)
		if response.Code != http.StatusOK {
			t.Fatalf("answer status = %d, want 200", response.Code)
		}
		assertResponse(callStudyAPI(t, db, userID, http.MethodGet, "/users/me/study-stats", ""), `{"today_solved_count":1,"streak_days":1}`)
		assertRowCount(t, db, 1, `SELECT COUNT(*) FROM user_study_days WHERE user_id = $1`, userID)
	})

	t.Run("S30 only study stats fail when they cannot be read", func(t *testing.T) {
		userID := solveOnDays(t, true, dec(28, 10))
		if _, err := db.Exec(`ALTER TABLE user_study_days RENAME COLUMN study_date TO hidden_date`); err != nil {
			t.Fatalf("hide column: %v", err)
		}
		t.Cleanup(func() {
			if _, err := db.Exec(`ALTER TABLE user_study_days RENAME COLUMN hidden_date TO study_date`); err != nil {
				t.Errorf("restore column: %v", err)
			}
		})

		response := callStudyAPI(t, db, userID, http.MethodGet, "/users/me/study-stats", "")
		if response.Code != http.StatusInternalServerError || strings.Contains(response.Body.String(), "streak_days") {
			t.Fatalf("study stats response = %d %s, want 500 without counts", response.Code, response.Body.String())
		}
		me := callStudyAPI(t, db, userID, http.MethodGet, "/users/me", "")
		if me.Code != http.StatusOK || !strings.Contains(me.Body.String(), `"display_name":"Integration User"`) ||
			!strings.Contains(me.Body.String(), "default_question_count") {
			t.Fatalf("me response = %d %s, want 200 with profile", me.Code, me.Body.String())
		}
	})
}

func jst(year int, month time.Month, day, hour, minute, second int) time.Time {
	return time.Date(year, month, day, hour, minute, second, 0, time.FixedZone("JST", 9*60*60))
}

// openStudyStatsDB builds all tables in an own schema, so other integration tests are not affected.
// The DB time zone is UTC, like production.
func openStudyStatsDB(t *testing.T) *sql.DB {
	t.Helper()
	setupDB := openSocialQueueIntegrationDB(t)
	// pgcrypto must stay in public for the other integration tests. Migration 016 skips the unique
	// constraint when public.answers already has it, so that table is removed.
	if _, err := setupDB.Exec(`
DROP SCHEMA IF EXISTS ` + studyStatsSchema + ` CASCADE;
CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA public;
DROP TABLE IF EXISTS public.answers CASCADE;
CREATE SCHEMA ` + studyStatsSchema); err != nil {
		t.Fatalf("create schema: %v", err)
	}
	// Migrations skip constraints whose names exist in any schema, so the schema is removed afterwards.
	t.Cleanup(func() {
		defer setupDB.Close()
		if _, err := setupDB.Exec(`DROP SCHEMA ` + studyStatsSchema + ` CASCADE`); err != nil {
			t.Errorf("drop schema: %v", err)
		}
	})

	db, err := sql.Open("postgres", studyStatsDatabaseURL(t))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}

	files, err := filepath.Glob(filepath.Join("..", "..", "..", "db", "migrations", "*.sql"))
	if err != nil {
		t.Fatalf("list migrations: %v", err)
	}
	sort.Strings(files)
	for _, file := range files {
		applySocialQueueMigration(t, db, filepath.Base(file))
	}
	installAnswerClock(t, db)
	return db
}

func studyStatsDatabaseURL(t *testing.T) string {
	t.Helper()
	databaseURL, err := url.Parse(os.Getenv("INTEGRATION_DATABASE_URL"))
	if err != nil {
		t.Fatalf("parse database url: %v", err)
	}
	query := databaseURL.Query()
	query.Set("search_path", studyStatsSchema+",public")
	query.Set("timezone", "UTC")
	databaseURL.RawQuery = query.Encode()
	return databaseURL.String()
}

// openCountingDB opens a database that counts every statement sent through it.
func openCountingDB(t *testing.T) (*sql.DB, *int) {
	t.Helper()
	connector, err := pq.NewConnector(studyStatsDatabaseURL(t))
	if err != nil {
		t.Fatalf("new connector: %v", err)
	}
	calls := new(int)
	return sql.OpenDB(countingConnector{Connector: connector, calls: calls}), calls
}

type countingConnector struct {
	driver.Connector
	calls *int
}

func (c countingConnector) Connect(ctx context.Context) (driver.Conn, error) {
	conn, err := c.Connector.Connect(ctx)
	if err != nil {
		return nil, err
	}
	return countingConn{Conn: conn, calls: c.calls}, nil
}

// countingConn has only the driver.Conn methods, so database/sql calls Prepare for every statement.
type countingConn struct {
	driver.Conn
	calls *int
}

func (c countingConn) Prepare(query string) (driver.Stmt, error) {
	*c.calls++
	return c.Conn.Prepare(query)
}

// installAnswerClock lets a test save an answer at a chosen time through the real save path.
// The database uses NOW() for answers, so a trigger replaces it while test_clock has a row.
func installAnswerClock(t *testing.T, db *sql.DB) {
	t.Helper()
	if _, err := db.Exec(`
CREATE TABLE test_clock (answered_at TIMESTAMPTZ NOT NULL);
CREATE FUNCTION use_test_clock() RETURNS trigger AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM test_clock) THEN
        NEW.updated_at := (SELECT answered_at FROM test_clock);
        IF TG_OP = 'INSERT' THEN
            NEW.created_at := NEW.updated_at;
        END IF;
    END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER answers_use_test_clock BEFORE INSERT OR UPDATE ON answers
    FOR EACH ROW EXECUTE FUNCTION use_test_clock();
`); err != nil {
		t.Fatalf("install answer clock: %v", err)
	}
}

func setAnswerClock(t *testing.T, db *sql.DB, at time.Time) {
	t.Helper()
	clearAnswerClock(t, db)
	if _, err := db.Exec(`INSERT INTO test_clock (answered_at) VALUES ($1)`, at); err != nil {
		t.Fatalf("set answer clock: %v", err)
	}
}

func clearAnswerClock(t *testing.T, db *sql.DB) {
	t.Helper()
	if _, err := db.Exec(`DELETE FROM test_clock`); err != nil {
		t.Fatalf("clear answer clock: %v", err)
	}
}

func saveAnswer(db *sql.DB, userID, questionID uuid.UUID, isCorrect bool) error {
	_, err := NewAnswerRepository(db).UpsertAndUpdateStats(context.Background(), domain.AnswerUpsertInput{
		UserID: userID.String(), QuestionID: questionID.String(), UserAnswer: "answer", IsCorrect: isCorrect,
	})
	return err
}

func solveAt(t *testing.T, db *sql.DB, userID, questionID uuid.UUID, at time.Time, isCorrect bool) {
	t.Helper()
	setAnswerClock(t, db, at)
	defer clearAnswerClock(t, db)
	if err := saveAnswer(db, userID, questionID, isCorrect); err != nil {
		t.Fatalf("save answer: %v", err)
	}
}

func insertStudyQuestion(t *testing.T, db *sql.DB, authorID uuid.UUID) uuid.UUID {
	t.Helper()
	questionID := uuid.New()
	if _, err := db.Exec(`
INSERT INTO questions (id, user_id, source_type, question_type, body, correct_answer)
VALUES ($1, $2, 'highlight', 'short_answer', 'body', 'answer')
`, questionID, authorID); err != nil {
		t.Fatalf("insert question: %v", err)
	}
	return questionID
}

// addTrigger runs the body on the table event until the current test ends.
func addTrigger(t *testing.T, db *sql.DB, table, event, body string) {
	t.Helper()
	if _, err := db.Exec(`
CREATE FUNCTION test_trigger() RETURNS trigger AS $$ BEGIN ` + body + ` END $$ LANGUAGE plpgsql;
CREATE TRIGGER test_trigger ` + event + ` ON ` + table + ` FOR EACH ROW EXECUTE FUNCTION test_trigger();`); err != nil {
		t.Fatalf("add trigger: %v", err)
	}
	t.Cleanup(func() {
		if _, err := db.Exec(`DROP FUNCTION test_trigger() CASCADE`); err != nil {
			t.Errorf("drop trigger: %v", err)
		}
	})
}

// callStudyAPI sends a request to the real handlers as the given user.
func callStudyAPI(t *testing.T, db *sql.DB, userID uuid.UUID, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	var firebaseUID string
	if err := db.QueryRow(`SELECT firebase_uid FROM users WHERE id = $1`, userID).Scan(&firebaseUID); err != nil {
		t.Fatalf("read firebase uid: %v", err)
	}
	userUsecase := usecase.NewUserUsecase(postgres.NewUserRepository(db))
	answerUsecase := usecase.NewAnswerUsecase(NewAnswerRepository(db), NewQuestionRepository(db).(domain.AnswerQuestionRepository))
	answerHandler := handler.NewAnswerHandler(answerUsecase, userUsecase, nil)

	e := echo.New()
	e.Use(func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			c.Set(middleware.ContextFirebaseUIDKey, firebaseUID)
			return next(c)
		}
	})
	e.POST("/questions/:id/answer", answerHandler.SubmitAnswer)
	e.GET("/users/me", handler.NewUserHandler(userUsecase, nil).GetMe)
	e.GET("/users/me/study-stats", answerHandler.GetStudyStats)

	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

func assertRowCount(t *testing.T, db *sql.DB, want int, query string, args ...any) {
	t.Helper()
	var got int
	if err := db.QueryRow(query, args...).Scan(&got); err != nil {
		t.Fatalf("count rows: %v", err)
	}
	if got != want {
		t.Fatalf("count = %d, want %d: %s", got, want, query)
	}
}

func assertStudyDays(t *testing.T, db *sql.DB, userID uuid.UUID, want ...string) {
	t.Helper()
	var got string
	if err := db.QueryRow(`
SELECT COALESCE(string_agg(study_date::text, ',' ORDER BY study_date), '')
FROM user_study_days
WHERE user_id = $1`, userID).Scan(&got); err != nil {
		t.Fatalf("read study days: %v", err)
	}
	if got != strings.Join(want, ",") {
		t.Fatalf("study days = %q, want %q", got, strings.Join(want, ","))
	}
}

func assertStudyStats(t *testing.T, db *sql.DB, userID uuid.UUID, now time.Time, todaySolvedCount, streakDays int) {
	t.Helper()
	got, err := NewAnswerRepository(db).GetStudyStats(context.Background(), userID.String(), now)
	if err != nil {
		t.Fatalf("get study stats: %v", err)
	}
	if want := (domain.StudyStats{TodaySolvedCount: todaySolvedCount, StreakDays: streakDays}); got != want {
		t.Fatalf("study stats at %s = %+v, want %+v", now.Format(time.RFC3339), got, want)
	}
}
