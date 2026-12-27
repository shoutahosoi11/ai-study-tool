import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { getApiErrorStatus } from "../../api/errors";
import { getUser } from "../../api/users";
import { FollowButton } from "../../components/common/FollowButton";
import { Spinner } from "../../components/common/Spinner";
import { setFollowingInFollowLists, useFollowListStore } from "../../hooks/useFollowListStore";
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
  const clearedCount = useFollowListStore((state) => state.clearedCount);

  useEffect(
    function () {
      getUser(userId)
        .then(setProfile)
        .catch(function (cause: unknown) {
          // 400 は形の違うID。どちらのURLにも利用者がいない。
          const status = getApiErrorStatus(cause);
          setError(status === 404 || status === 400 ? "見つかりません" : "プロフィールの取得に失敗しました");
        })
        .finally(function () {
          setLoading(false);
        });
    },
    [userId],
  );

  function handleFollowChange(isFollowing: boolean) {
    setFollowingInFollowLists(userId, isFollowing, clearedCount);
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

  if (error) {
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
            userId={userId}
            userName={profile.display_name || profile.username}
            isFollowing={profile.is_following}
            onChange={handleFollowChange}
          />
        </div>
      )}
    </div>
  );
}
