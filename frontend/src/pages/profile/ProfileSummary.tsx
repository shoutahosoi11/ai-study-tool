import { Link } from "react-router-dom";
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
        <CountLink to={`/users/${profile.id}/following`} count={profile.following_count} label="フォロー" />
        <CountLink to={`/users/${profile.id}/followers`} count={profile.follower_count} label="フォロワー" />
      </div>
    </>
  );
}

function CountLink({ to, count, label }: { to: string; count: number; label: string }) {
  return (
    <Link to={to} style={{ color: "inherit", textDecoration: "none" }}>
      <span style={{ fontWeight: 700 }}>{count}</span>
      <span style={{ color: theme.colors.secondary, fontSize: theme.fontSize.sm, marginLeft: theme.spacing.xs }}>{label}</span>
    </Link>
  );
}
