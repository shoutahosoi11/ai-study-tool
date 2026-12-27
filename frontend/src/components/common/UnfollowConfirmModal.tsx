import { useEffect, useRef } from "react";
import { theme } from "../../theme";
import { Button } from "./Button";

type Props = {
  userName: string;
  openButton: HTMLElement;
  busy: boolean;
  error: string;
  onConfirm: () => void;
  onClose: () => void;
};

export function UnfollowConfirmModal({ userName, openButton, busy, error, onConfirm, onClose }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(
    function () {
      // 画面の順で最初のボタン（キャンセル）にフォーカスする。
      dialogRef.current?.querySelector("button")?.focus();
      return function () {
        openButton.focus();
      };
    },
    [openButton],
  );

  // 通信中はフォーカスが確認の外に出るので、Esc は document で受ける。
  useEffect(
    function () {
      function handleKeyDown(event: KeyboardEvent) {
        if (event.key === "Escape" && !busy) onClose();
      }
      document.addEventListener("keydown", handleKeyDown);
      return function () {
        document.removeEventListener("keydown", handleKeyDown);
      };
    },
    [busy, onClose],
  );

  return (
    <div
      ref={dialogRef}
      onClick={function (event) {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="unfollow-title"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0, 0, 0, 0.6)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: theme.spacing.md,
        // 画面下のタブ（z-index 100）より上に出す。
        zIndex: 240,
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
          id="unfollow-title"
          style={{ margin: 0, fontSize: theme.fontSize.lg, color: theme.colors.danger, overflowWrap: "anywhere" }}
        >
          {userName}さんのフォローを解除しますか？
        </h3>
        {error && (
          <p role="alert" style={{ margin: 0, fontSize: theme.fontSize.xs, color: theme.colors.danger }}>
            {error}
          </p>
        )}
        <div style={{ display: "flex", gap: theme.spacing.sm, justifyContent: "flex-end" }}>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            キャンセル
          </Button>
          <Button variant="danger" onClick={onConfirm} loading={busy}>
            解除
          </Button>
        </div>
      </div>
    </div>
  );
}
