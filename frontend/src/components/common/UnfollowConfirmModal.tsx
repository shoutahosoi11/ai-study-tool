import { useEffect, useRef } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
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

  // 画面の順で、キャンセル、解除。通信中は空になる。
  function getEnabledButtons() {
    return Array.from(dialogRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
  }

  useEffect(
    function () {
      getEnabledButtons()[0]?.focus();
      return function () {
        openButton.focus();
      };
    },
    [openButton],
  );

  // フォーカスが確認の外にあっても閉じられるように、Esc は document で受ける。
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

  function keepTabInside(event: ReactKeyboardEvent) {
    if (event.key !== "Tab") return;
    event.preventDefault();
    const buttons = getEnabledButtons();
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = current + (event.shiftKey ? -1 : 1);
    buttons[(next + buttons.length) % buttons.length]?.focus();
  }

  function handleConfirm() {
    // この後どちらのボタンも押せなくなる。フォーカスが裏の画面に出ないように、先に確認の枠へ移す。
    dialogRef.current?.focus();
    onConfirm();
  }

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      onKeyDown={keepTabInside}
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
        outline: "none",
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
          <Button variant="danger" onClick={handleConfirm} loading={busy}>
            解除
          </Button>
        </div>
      </div>
    </div>
  );
}
