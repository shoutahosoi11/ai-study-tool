import type { AxiosError } from "axios";
import { useState } from "react";
import { getApiErrorStatus } from "../../api/errors";
import { updateSavedQuestionNote } from "../../api/questions";
import { Button } from "../../components/common/Button";
import { filterSavedQuestions } from "../../lib/savedQuestionFilter";
import { theme } from "../../theme";
import type { SavedQuestion, SavedQuestionNoteConflict } from "../../types/question";
import { SavedQuestionNote, type NoteEdit } from "./SavedQuestionNote";

const NOTE_MAX_LENGTH = 500;

type Props = {
  questions: SavedQuestion[];
  loading: boolean;
  error: string;
  // The returned function tells whether the response of this save is still the newest.
  onNoteSaveStart: (questionId: string) => () => boolean;
  onNoteChange: (questionId: string, note: string) => void;
  onNoteConflict: (questionId: string, currentNote: string) => void;
  onClose: () => void;
};

function formatSavedAt(savedAt: string) {
  const date = new Date(savedAt);
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toLocaleString("ja-JP");
}

export function SavedQuestionsModal({
  questions,
  loading,
  error,
  onNoteSaveStart,
  onNoteChange,
  onNoteConflict,
  onClose,
}: Props) {
  // Kept here, not in each item, so that input survives while an item is not rendered.
  const [noteEdits, setNoteEdits] = useState<Record<string, NoteEdit>>({});
  const [searchText, setSearchText] = useState("");
  const shownQuestions = filterSavedQuestions(questions, searchText);

  function setNoteEdit(questionId: string, edit: NoteEdit) {
    setNoteEdits(function (prev) {
      return { ...prev, [questionId]: edit };
    });
  }

  function removeNoteEdit(questionId: string) {
    setNoteEdits(function (prev) {
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
  }

  async function handleSaveNote(questionId: string, edit: NoteEdit) {
    const note = edit.draft.trim();
    if ([...note].length > NOTE_MAX_LENGTH) {
      setNoteEdit(questionId, { ...edit, error: `メモは${NOTE_MAX_LENGTH}文字以内で入力してください` });
      return;
    }

    setNoteEdit(questionId, { ...edit, saving: true, error: "" });
    const acceptResponse = onNoteSaveStart(questionId);
    try {
      const result = await updateSavedQuestionNote(questionId, { note, original_note: edit.originalNote });
      removeNoteEdit(questionId);
      if (acceptResponse()) {
        onNoteChange(questionId, result.note);
      }
    } catch (saveError) {
      if (getApiErrorStatus(saveError) === 409) {
        const conflict = (saveError as AxiosError<SavedQuestionNoteConflict>).response!.data;
        setNoteEdit(questionId, {
          ...edit,
          originalNote: conflict.current_note,
          conflictNote: conflict.current_note,
          saving: false,
          error: "",
        });
        if (acceptResponse()) {
          onNoteConflict(questionId, conflict.current_note);
        }
        return;
      }

      setNoteEdit(questionId, { ...edit, saving: false, error: "メモの保存に失敗しました" });
    }
  }
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: theme.spacing.md,
        zIndex: 240,
      }}
      onClick={function (event) {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "760px",
          maxHeight: "88vh",
          overflowY: "auto",
          background: theme.colors.background,
          borderRadius: theme.radius.md,
          padding: theme.spacing.lg,
          display: "flex",
          flexDirection: "column",
          gap: theme.spacing.md,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: theme.spacing.md }}>
          <div style={{ display: "flex", flexDirection: "column", gap: theme.spacing.xs }}>
            <p style={{ margin: 0, color: theme.colors.secondary, fontSize: theme.fontSize.sm }}>
              問題
            </p>
            <p style={{ margin: 0, fontSize: theme.fontSize.base, fontWeight: 700 }}>
              保存済み問題
            </p>
          </div>
          <Button variant="ghost" onClick={onClose}>
            閉じる
          </Button>
        </div>

        {loading ? (
          <p style={{ margin: 0, color: theme.colors.secondary, fontSize: theme.fontSize.sm }}>
            読み込み中...
          </p>
        ) : error ? (
          <p style={{ margin: 0, color: theme.colors.danger, fontSize: theme.fontSize.sm }}>
            {error}
          </p>
        ) : questions.length === 0 ? (
          <p style={{ margin: 0, color: theme.colors.secondary, fontSize: theme.fontSize.sm }}>
            まだ保存した問題がありません
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: theme.spacing.md }}>
            <label style={{ display: "flex", flexDirection: "column", gap: theme.spacing.xs }}>
              <span style={{ fontSize: theme.fontSize.xs, color: theme.colors.secondary }}>検索</span>
              <input
                type="search"
                value={searchText}
                onChange={function (event) {
                  setSearchText(event.target.value);
                }}
                style={{
                  width: "100%",
                  padding: theme.spacing.sm,
                  border: `1px solid ${theme.colors.border}`,
                  borderRadius: theme.radius.sm,
                  fontSize: theme.fontSize.sm,
                  background: theme.colors.background,
                  color: theme.colors.primary,
                  boxSizing: "border-box",
                }}
              />
            </label>
            {shownQuestions.length === 0 && (
              <p style={{ margin: 0, color: theme.colors.secondary, fontSize: theme.fontSize.sm }}>
                見つかりません
              </p>
            )}
            {shownQuestions.map(function (question, index) {
              return (
                <div
                  key={question.id}
                  style={{
                    border: `1px solid ${theme.colors.border}`,
                    borderRadius: theme.radius.md,
                    background: theme.colors.backgroundAlt,
                    padding: theme.spacing.md,
                    display: "flex",
                    flexDirection: "column",
                    gap: theme.spacing.sm,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: theme.spacing.md, alignItems: "center" }}>
                    <p style={{ margin: 0, color: theme.colors.secondary, fontSize: theme.fontSize.xs }}>
                      保存済み問題 {index + 1}
                    </p>
                    <span
                      style={{
                        fontSize: theme.fontSize.xs,
                        color: theme.colors.secondary,
                        border: `1px solid ${theme.colors.border}`,
                        borderRadius: theme.radius.full,
                        padding: `${theme.spacing.xs} ${theme.spacing.sm}`,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {question.question_type === "multiple_choice" ? "選択式" : "記述式"}
                    </span>
                  </div>
                  <p style={{ margin: 0, fontWeight: 700, fontSize: theme.fontSize.base }}>
                    {question.content}
                  </p>
                  {question.options.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: theme.spacing.xs }}>
                      {question.options.map(function (option) {
                        return (
                          <p key={option} style={{ margin: 0, fontSize: theme.fontSize.sm }}>
                            ・{option}
                          </p>
                        );
                      })}
                    </div>
                  )}
                  <p style={{ margin: 0, fontSize: theme.fontSize.sm }}>
                    正解: {question.correct_answer}
                  </p>
                  <p style={{ margin: 0, fontSize: theme.fontSize.sm, color: theme.colors.secondary }}>
                    解説: {question.explanation}
                  </p>
                  <SavedQuestionNote
                    note={question.note}
                    edit={noteEdits[question.id]}
                    onStart={function () {
                      setNoteEdit(question.id, {
                        draft: question.note,
                        originalNote: question.note,
                        saving: false,
                        error: "",
                      });
                    }}
                    onDraftChange={function (draft) {
                      setNoteEdit(question.id, { ...noteEdits[question.id], draft });
                    }}
                    onSave={function () {
                      void handleSaveNote(question.id, noteEdits[question.id]);
                    }}
                    onCancel={function () {
                      const { conflictNote } = noteEdits[question.id];
                      if (conflictNote !== undefined) {
                        onNoteChange(question.id, conflictNote);
                      }
                      removeNoteEdit(question.id);
                    }}
                  />
                  <p style={{ margin: 0, fontSize: theme.fontSize.xs, color: theme.colors.secondary }}>
                    保存日時: {formatSavedAt(question.saved_at)}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
