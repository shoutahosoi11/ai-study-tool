-- name: FollowUser :execrows
INSERT INTO follows (follower_id, followee_id)
VALUES ($1, $2)
ON CONFLICT (follower_id, followee_id) DO NOTHING;

-- name: UnfollowUser :execrows
DELETE FROM follows
WHERE follower_id = $1 AND followee_id = $2;

-- name: ListCommentsByPostID :many
SELECT
    c.id,
    c.post_id,
    c.user_id,
    u.username,
    u.display_name,
    u.avatar_url,
    c.content,
    c.created_at
FROM comments c
JOIN users u ON u.id = c.user_id
WHERE c.post_id = $1
ORDER BY c.created_at DESC
LIMIT $2 OFFSET $3;

-- name: GetFollowStats :one
SELECT
    (SELECT COUNT(*) FROM follows AS followers WHERE followers.followee_id = sqlc.arg(user_id)) AS follower_count,
    (SELECT COUNT(*) FROM follows AS followings WHERE followings.follower_id = sqlc.arg(user_id)) AS following_count,
    EXISTS (
        SELECT 1 FROM follows AS viewer_follow
        WHERE viewer_follow.follower_id = sqlc.arg(viewer_id) AND viewer_follow.followee_id = sqlc.arg(user_id)
    ) AS is_following;

-- name: ListFollowing :many
SELECT
    u.id,
    u.username,
    u.display_name,
    u.avatar_url,
    f.created_at AS followed_at,
    EXISTS (
        SELECT 1 FROM follows AS viewer_follow
        WHERE viewer_follow.follower_id = sqlc.arg(viewer_id) AND viewer_follow.followee_id = u.id
    ) AS is_following
FROM follows AS f
JOIN users AS u ON u.id = f.followee_id
WHERE f.follower_id = sqlc.arg(user_id)
  AND (
    sqlc.narg(after_followed_at)::timestamptz IS NULL
    OR (f.created_at, f.followee_id) < (sqlc.narg(after_followed_at)::timestamptz, sqlc.narg(after_user_id)::uuid)
  )
ORDER BY f.created_at DESC, f.followee_id DESC
LIMIT sqlc.arg(row_limit);

-- name: ListFollowers :many
SELECT
    u.id,
    u.username,
    u.display_name,
    u.avatar_url,
    f.created_at AS followed_at,
    EXISTS (
        SELECT 1 FROM follows AS viewer_follow
        WHERE viewer_follow.follower_id = sqlc.arg(viewer_id) AND viewer_follow.followee_id = u.id
    ) AS is_following
FROM follows AS f
JOIN users AS u ON u.id = f.follower_id
WHERE f.followee_id = sqlc.arg(user_id)
  AND (
    sqlc.narg(after_followed_at)::timestamptz IS NULL
    OR (f.created_at, f.follower_id) < (sqlc.narg(after_followed_at)::timestamptz, sqlc.narg(after_user_id)::uuid)
  )
ORDER BY f.created_at DESC, f.follower_id DESC
LIMIT sqlc.arg(row_limit);
