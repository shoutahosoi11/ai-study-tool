import { useState } from "react";
import { getApiErrorMessage, getApiErrorStatus } from "../../api/errors";
import { deletePostComment } from "../../api/posts";
import { Button } from "../common/Button";
import { theme } from "../../theme";

type DeleteCommentModalProps = {
  postId: string;
  commentId: string;
  onClose: () => void;
  onDeleted: () => void;
};

export function DeleteCommentModal({ postId, commentId, onClose, onDeleted }: DeleteCommentModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleDelete() {
    setError("");
    setBusy(true);
    try {
      await deletePostComment(postId, commentId);
      onDeleted();
    } catch (err) {
      // Already gone, so the screen ends up the same as a successful delete.
      if (getApiErrorStatus(err) === 404 && getApiErrorMessage(err) === "comment not found") {
        onDeleted();
      } else {
        setError("コメントの削除に失敗しました。時間をおいてお試しください");
        setBusy(false);
      }
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-comment-title"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0, 0, 0, 0.6)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: theme.spacing.md,
        // above the post detail modal (230)
        zIndex: 240,
      }}
      onClick={function (event) {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "26rem",
          display: "flex",
          flexDirection: "column",
          gap: theme.spacing.md,
          padding: theme.spacing.lg,
          borderRadius: theme.radius.md,
          border: `1px solid ${theme.colors.danger}`,
          background: theme.colors.backgroundAlt,
        }}
      >
        <h3
          id="delete-comment-title"
          style={{ margin: 0, fontSize: theme.fontSize.lg, color: theme.colors.danger }}
        >
          コメントを削除しますか？
        </h3>
        <p style={{ margin: 0, fontSize: theme.fontSize.sm, color: theme.colors.secondary }}>
          この操作は取り消せません。
        </p>

        {error && (
          <p style={{ margin: 0, fontSize: theme.fontSize.xs, color: theme.colors.danger }}>
            {error}
          </p>
        )}

        <div style={{ display: "flex", gap: theme.spacing.sm, justifyContent: "flex-end" }}>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            キャンセル
          </Button>
          <Button variant="danger" onClick={handleDelete} loading={busy}>
            削除
          </Button>
        </div>
      </div>
    </div>
  );
}
