import { Avatar } from "../../components/common/Avatar";
import { theme } from "../../theme";
import type { FollowCounts, PublicUserProfile } from "../../types/user";

type Props = {
  profile: PublicUserProfile & FollowCounts;
};

// 自分と他の人のプロフィールで共通の部分（名前、自己紹介、人数）。
export function ProfileSummary({ profile }: Props) {
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: theme.spacing.md }}>
        <Avatar name={profile.display_name || profile.username} src={profile.avatar_url} size={64} />
        <div>
          <p style={{ margin: 0, fontWeight: 700, fontSize: theme.fontSize.lg }}>{profile.display_name}</p>
          <p style={{ margin: 0, color: theme.colors.secondary, fontSize: theme.fontSize.sm }}>@{profile.username}</p>
        </div>
      </div>
      {profile.bio && (
        <p style={{ margin: 0, fontSize: theme.fontSize.sm }}>{profile.bio}</p>
      )}
      <div style={{ display: "flex", gap: theme.spacing.xl }}>
        <div>
          <span style={{ fontWeight: 700 }}>{profile.following_count}</span>
          <span style={{ color: theme.colors.secondary, fontSize: theme.fontSize.sm, marginLeft: theme.spacing.xs }}>フォロー</span>
        </div>
        <div>
          <span style={{ fontWeight: 700 }}>{profile.follower_count}</span>
          <span style={{ color: theme.colors.secondary, fontSize: theme.fontSize.sm, marginLeft: theme.spacing.xs }}>フォロワー</span>
        </div>
      </div>
    </>
  );
}
