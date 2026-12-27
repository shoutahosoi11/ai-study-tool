import { Link } from "react-router-dom";
import { Avatar } from "../../components/common/Avatar";
import { Button } from "../../components/common/Button";
import { FollowButton } from "../../components/common/FollowButton";
import { EmptyState } from "../../components/timeline/EmptyState";
import { LoadingState } from "../../components/timeline/LoadingState";
import { useFollowList } from "../../hooks/useFollowList";
import { theme } from "../../theme";
import type { FollowListKind, FollowListUser } from "../../types/user";

type Props = {
  listKey: string;
  userId: string;
  kind: FollowListKind;
};

export function FollowListPage({ listKey, userId, kind }: Props) {
  const { users, loading, error, loadMore, hasMore } = useFollowList(listKey, userId, kind);

  return (
    <div style={{ padding: theme.spacing.md }}>
      <h2 style={{ fontSize: theme.fontSize.lg, fontWeight: 700, margin: `0 0 ${theme.spacing.lg}` }}>
        {kind === "following" ? "フォロー中" : "フォロワー"}
      </h2>
      <ul
        style={{
          display: "flex",
          flexDirection: "column",
          gap: theme.spacing.md,
          margin: 0,
          padding: 0,
          listStyle: "none",
        }}
      >
        {users.map(function (user) {
          return <FollowListRow key={user.id} user={user} />;
        })}
      </ul>
      {error && (
        <p role="alert" style={{ color: theme.colors.danger, fontSize: theme.fontSize.sm }}>
          {error}
        </p>
      )}
      {loading && <LoadingState />}
      {!loading && !error && users.length === 0 && <EmptyState title="まだいません" />}
      {!loading && hasMore && (
        <div style={{ display: "flex", justifyContent: "center", marginTop: theme.spacing.md }}>
          <Button variant="outline" onClick={loadMore}>
            More
          </Button>
        </div>
      )}
    </div>
  );
}

function FollowListRow({ user }: { user: FollowListUser }) {
  const displayName = user.display_name || user.username;

  return (
    <li style={{ display: "flex", alignItems: "center", gap: theme.spacing.md }}>
      <Avatar name={displayName} src={user.avatar_url} />
      <Link
        to={`/users/${user.id}`}
        style={{
          display: "flex",
          flexDirection: "column",
          minWidth: 0,
          color: "inherit",
          textDecoration: "none",
          overflowWrap: "anywhere",
        }}
      >
        <strong>{displayName}</strong>
        <span style={{ color: theme.colors.secondary, fontSize: theme.fontSize.sm }}>@{user.username}</span>
      </Link>
      {/* 幅だけを固定する。どの文言でもボタンは1行で、名前の折り返し方も変わらない。失敗の文言が出た行は高くなる。 */}
      {!user.is_me && (
        <div style={{ display: "grid", justifyItems: "end", flex: "0 0 9rem", marginLeft: "auto" }}>
          <FollowButton userId={user.id} userName={displayName} isFollowing={user.is_following} />
        </div>
      )}
    </li>
  );
}
