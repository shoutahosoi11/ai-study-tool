import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { getApiErrorStatus } from "../../api/errors";
import { getUser } from "../../api/users";
import { FollowButton } from "../../components/common/FollowButton";
import { Spinner } from "../../components/common/Spinner";
import { useFollowListStore } from "../../hooks/useFollowListStore";
import { theme } from "../../theme";
import type { UserProfileResponse } from "../../types/user";
import { ProfileSummary } from "./ProfileSummary";

type Props = {
  userId: string;
};

export function UserProfilePage({ userId }: Props) {
  const [profile, setProfile] = useState<UserProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // URL のIDは大文字のこともある。フォローの状態は、一覧の行と同じサーバーのIDでそろえる。
  const serverUserId = profile?.id ?? userId;
  const followChange = useFollowListStore((state) => state.followChanges[serverUserId]);

  useEffect(
    function () {
      let ignore = false;
      // ボタンはすぐ替え、人数はサーバーから読み直す。読み直しの間も今の表示のままにする。
      if (followChange) {
        setProfile((prev) => prev && { ...prev, is_following: followChange.isFollowing });
      }
      getUser(userId)
        .then(function (res) {
          if (!ignore) setProfile(res);
        })
        .catch(function (cause: unknown) {
          if (ignore) return;
          // 400 は形の違うID。どちらのURLにも利用者がいない。
          const status = getApiErrorStatus(cause);
          setError(status === 404 || status === 400 ? "見つかりません" : "プロフィールの取得に失敗しました");
        })
        .finally(function () {
          if (!ignore) setLoading(false);
        });
      return function () {
        ignore = true;
      };
    },
    [userId, followChange],
  );

  function handleFollowChange(isFollowing: boolean) {
    setProfile(function (prev) {
      if (!prev) return prev;
      return { ...prev, is_following: isFollowing, follower_count: prev.follower_count + (isFollowing ? 1 : -1) };
    });
  }

  if (loading) {
    return (
      <div style={{ display: "flex", justifyContent: "center", padding: theme.spacing.xl }}>
        <Spinner />
      </div>
    );
  }

  // 読み直しの失敗では、今の表示を残す。
  if (error && !profile) {
    return <p style={{ color: theme.colors.danger, padding: theme.spacing.md }}>{error}</p>;
  }

  // 自分のURLは、設定のある自分のプロフィールに置き換える（履歴に残さない）。
  if (profile?.is_me) {
    return <Navigate to="/?tab=profile" replace />;
  }

  return (
    <div style={{ padding: theme.spacing.md }}>
      <h2 style={{ fontSize: theme.fontSize.lg, fontWeight: 700, margin: `0 0 ${theme.spacing.lg}` }}>
        プロフィール
      </h2>
      {profile && (
        <div style={{ display: "flex", flexDirection: "column", gap: theme.spacing.lg }}>
          <ProfileSummary profile={profile} />
          <FollowButton
            userId={serverUserId}
            userName={profile.display_name || profile.username}
            isFollowing={profile.is_following}
            onChange={handleFollowChange}
          />
        </div>
      )}
    </div>
  );
}
