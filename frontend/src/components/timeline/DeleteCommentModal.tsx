import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, RefObject } from "react";
import { getApiErrorMessage, getApiErrorStatus } from "../../api/errors";
import { deletePostComment } from "../../api/posts";
import { Button } from "../common/Button";
import { theme } from "../../theme";

type DeleteCommentModalProps = {
  postId: string;
  commentId: string;
  openButton: HTMLElement;
  backgroundRef: RefObject<HTMLElement>;
  onClose: () => void;
  onDeleted: () => void;
};

export function DeleteCommentModal({
  postId,
  commentId,
  openButton,
  backgroundRef,
  onClose,
  onDeleted,
}: DeleteCommentModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);

  // In the order of the screen: cancel, then delete. Empty while deleting.
  function getEnabledButtons() {
    return Array.from(dialogRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
  }

  useEffect(
    function () {
      const background = backgroundRef.current;
      // React 18 has no inert prop.
      background?.setAttribute("inert", "");
      getEnabledButtons()[0]?.focus();
      return function () {
        // inert has to go first: nothing inside an inert element can take the focus.
        background?.removeAttribute("inert");
        if (openButton.isConnected) {
          openButton.focus();
        } else {
          background?.focus();
        }
      };
    },
    [backgroundRef, openButton]
  );

  useEffect(
    function () {
      if (error) {
        getEnabledButtons()[1]?.focus();
      }
    },
    [error]
  );

  function keepTabInside(event: KeyboardEvent) {
    if (event.key !== "Tab") {
      return;
    }
    event.preventDefault();
    const buttons = getEnabledButtons();
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = current + (event.shiftKey ? -1 : 1);
    buttons[(next + buttons.length) % buttons.length]?.focus();
  }

  async function handleDelete() {
    // Both buttons are about to be disabled, which would drop the focus to the page behind.
    dialogRef.current?.focus();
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
      ref={dialogRef}
      tabIndex={-1}
      onKeyDown={keepTabInside}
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
        outline: "none",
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
          <p role="alert" style={{ margin: 0, fontSize: theme.fontSize.xs, color: theme.colors.danger }}>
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
