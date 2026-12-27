import { useRef, useState } from "react";
import { followUser, unfollowUser } from "../../api/users";
import { finishFollowRequest, startFollowRequest, useFollowListStore } from "../../hooks/useFollowListStore";
import { theme } from "../../theme";
import { Button } from "./Button";
import { UnfollowConfirmModal } from "./UnfollowConfirmModal";

type Props = {
  userId: string;
  userName: string;
  isFollowing: boolean;
  // フォローや解除がサーバーで成功した後にだけ呼ぶ。一覧の行はストアがそろえるので、行では渡さない。
  onChange?: (isFollowing: boolean) => void;
};

export function FollowButton({ userId, userName, isFollowing, onChange }: Props) {
  // null なら確認は閉じている。閉じたときにこのボタンへフォーカスを戻す。
  const [confirmOpener, setConfirmOpener] = useState<HTMLButtonElement | null>(null);
  const buttonAreaRef = useRef<HTMLDivElement>(null);
  const busy = useFollowListStore((state) => Boolean(state.pendingUserIds[userId]));
  const [error, setError] = useState("");

  async function sendFollowChange(nextIsFollowing: boolean) {
    setError("");
    const clearedCount = startFollowRequest(userId);
    try {
      await (nextIsFollowing ? followUser(userId) : unfollowUser(userId));
      if (finishFollowRequest(userId, clearedCount, nextIsFollowing)) onChange?.(nextIsFollowing);
      setConfirmOpener(null);
    } catch {
      finishFollowRequest(userId, clearedCount);
      setError("フォローの更新に失敗しました");
    }
  }

  function closeConfirm() {
    setError("");
    setConfirmOpener(null);
  }

  function handlePress() {
    if (isFollowing) {
      setConfirmOpener(buttonAreaRef.current?.querySelector("button") ?? null);
      return;
    }
    void sendFollowChange(true);
  }

  return (
    <div ref={buttonAreaRef} style={{ alignSelf: "flex-start" }}>
      <Button variant={isFollowing ? "outline" : "primary"} onClick={handlePress} loading={busy}>
        {isFollowing ? "フォロー中" : "フォローする"}
      </Button>
      {/* 確認が開いている間の失敗は、確認の中に出す。 */}
      {error && !confirmOpener && (
        <p role="alert" style={{ margin: `${theme.spacing.xs} 0 0`, color: theme.colors.danger, fontSize: theme.fontSize.sm }}>
          {error}
        </p>
      )}
      {confirmOpener && (
        <UnfollowConfirmModal
          userName={userName}
          openButton={confirmOpener}
          busy={busy}
          error={error}
          onConfirm={function () {
            void sendFollowChange(false);
          }}
          onClose={closeConfirm}
        />
      )}
    </div>
  );
}
