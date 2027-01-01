import { Button } from "../../components/common/Button";
import { theme } from "../../theme";

export type NoteEdit = {
  draft: string;
  originalNote: string;
  saving: boolean;
  error: string;
  // Set after a 409: the note now stored on the server.
  conflictNote?: string;
};

type Props = {
  note: string;
  edit: NoteEdit | undefined;
  onStart: () => void;
  onDraftChange: (draft: string) => void;
  onSave: () => void;
  onCancel: () => void;
};

const labelStyle = {
  fontSize: theme.fontSize.xs,
  color: theme.colors.secondary,
};

export function SavedQuestionNote({ note, edit, onStart, onDraftChange, onSave, onCancel }: Props) {
  if (!edit) {
    return (
      <>
        {note && (
          <div
            style={{
              borderRadius: theme.radius.sm,
              background: theme.colors.background,
              border: `1px solid ${theme.colors.border}`,
              padding: theme.spacing.sm,
            }}
          >
            <p style={{ margin: `0 0 ${theme.spacing.xs}`, ...labelStyle }}>自分のメモ</p>
            <p style={{ margin: 0, fontSize: theme.fontSize.sm, whiteSpace: "pre-wrap" }}>{note}</p>
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button variant="ghost" onClick={onStart}>
            メモを編集
          </Button>
        </div>
      </>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: theme.spacing.sm }}>
      <label style={{ display: "flex", flexDirection: "column", gap: theme.spacing.xs }}>
        <span style={labelStyle}>自分のメモ</span>
        <textarea
          value={edit.draft}
          onChange={function (event) {
            onDraftChange(event.target.value);
          }}
          disabled={edit.saving}
          rows={4}
          style={{
            width: "100%",
            resize: "vertical",
            padding: theme.spacing.sm,
            border: `1px solid ${theme.colors.border}`,
            borderRadius: theme.radius.sm,
            fontSize: theme.fontSize.sm,
            background: theme.colors.background,
            boxSizing: "border-box",
          }}
        />
      </label>
      {edit.conflictNote !== undefined && (
        <div style={{ fontSize: theme.fontSize.sm }}>
          <p style={{ margin: 0, color: theme.colors.danger }}>別の画面で変更されました</p>
          <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>今のメモ: {edit.conflictNote || "（空）"}</p>
        </div>
      )}
      {edit.error && (
        <p style={{ margin: 0, color: theme.colors.danger, fontSize: theme.fontSize.sm }}>{edit.error}</p>
      )}
      <div style={{ display: "flex", gap: theme.spacing.sm, justifyContent: "flex-end" }}>
        <Button variant="ghost" onClick={onCancel} disabled={edit.saving}>
          キャンセル
        </Button>
        <Button onClick={onSave} loading={edit.saving}>
          保存
        </Button>
      </div>
    </div>
  );
}
