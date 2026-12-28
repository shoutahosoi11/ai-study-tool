import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getMe, updateQuestionSettings } from "../../api/users";
import { signOutUser } from "../../api/auth";
import { DeleteAccountModal } from "./DeleteAccountModal";
import { StudyStatsSummary } from "./StudyStatsSummary";
import { Avatar } from "../../components/common/Avatar";
import { Button } from "../../components/common/Button";
import { Spinner } from "../../components/common/Spinner";
import { theme } from "../../theme";
import type { MeResponse } from "../../types/user";

type UserProfile = MeResponse & {
  follower_count?: number;
  following_count?: number;
};

function resolveDefaultQuestionCount(value?: number) {
  return typeof value === "number" ? value : 3;
}

export function ProfilePage() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [defaultQuestionCount, setDefaultQuestionCount] = useState(3);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState("");
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  useEffect(function () {
    getMe()
      .then(function (res) {
        setProfile(res);
        setDefaultQuestionCount(resolveDefaultQuestionCount(res.default_question_count));
      })
      .catch(function () {
        setError("プロフィールの取得に失敗しました");
      })
      .finally(function () {
        setLoading(false);
      });
  }, []);

  async function handleSignOut() {
    await signOutUser();
    navigate("/login");
  }

  async function handleAccountDeleted() {
    // サーバー側でアカウントとセッションは消えているため、ローカルの
    // サインアウトが失敗しても導線は止めない。
    try {
      await signOutUser();
    } catch {
      // no-op
    }
    navigate("/login", { replace: true });
  }

  async function handleSaveQuestionSettings() {
    setSettingsMessage("");
    setSavingSettings(true);
    try {
      const updated = await updateQuestionSettings(defaultQuestionCount);
      setProfile(updated);
      setDefaultQuestionCount(resolveDefaultQuestionCount(updated.default_question_count));
      setSettingsMessage("既定の出題数を保存しました");
    } catch {
      setSettingsMessage("既定の出題数の保存に失敗しました");
    } finally {
      setSavingSettings(false);
    }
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

  return (
    <div style={{ padding: theme.spacing.md }}>
      <h2 style={{ fontSize: theme.fontSize.lg, fontWeight: 700, margin: `0 0 ${theme.spacing.lg}` }}>
        プロフィール
      </h2>
      {profile && (
        <div style={{ display: "flex", flexDirection: "column", gap: theme.spacing.lg }}>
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
              <span style={{ fontWeight: 700 }}>{profile.following_count ?? 0}</span>
              <span style={{ color: theme.colors.secondary, fontSize: theme.fontSize.sm, marginLeft: theme.spacing.xs }}>フォロー</span>
            </div>
            <div>
              <span style={{ fontWeight: 700 }}>{profile.follower_count ?? 0}</span>
              <span style={{ color: theme.colors.secondary, fontSize: theme.fontSize.sm, marginLeft: theme.spacing.xs }}>フォロワー</span>
            </div>
          </div>
          <StudyStatsSummary />
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: theme.spacing.sm,
              padding: theme.spacing.md,
              borderRadius: theme.radius.md,
              border: `1px solid ${theme.colors.border}`,
              background: theme.colors.background,
            }}
          >
            <p style={{ margin: 0, fontWeight: 700, fontSize: theme.fontSize.sm }}>既定の出題数</p>
            <select
              value={defaultQuestionCount}
              onChange={function (event) {
                setDefaultQuestionCount(Number(event.target.value));
              }}
              style={{
                padding: theme.spacing.sm,
                borderRadius: theme.radius.sm,
                border: `1px solid ${theme.colors.border}`,
                fontSize: theme.fontSize.sm,
                background: theme.colors.background,
              }}
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(function (count) {
                return (
                  <option key={count} value={count}>
                    {count}問
                  </option>
                );
              })}
              <option value={0}>全部（安全のため最大20問）</option>
            </select>
            <p style={{ margin: 0, color: theme.colors.secondary, fontSize: theme.fontSize.xs }}>
              「問題を解く」を押した時は、この設定がそのまま使われます。
            </p>
            {settingsMessage && (
              <p
                style={{
                  margin: 0,
                  color: settingsMessage.indexOf("失敗") >= 0 ? theme.colors.danger : theme.colors.success,
                  fontSize: theme.fontSize.xs,
                }}
              >
                {settingsMessage}
              </p>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <Button onClick={handleSaveQuestionSettings} loading={savingSettings}>
                保存
              </Button>
            </div>
          </div>
          <Button variant="outline" onClick={handleSignOut}>
            ログアウト
          </Button>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: theme.spacing.sm,
              padding: theme.spacing.md,
              borderRadius: theme.radius.md,
              border: `1px solid ${theme.colors.danger}40`,
              background: `${theme.colors.danger}0d`,
            }}
          >
            <p style={{ margin: 0, fontWeight: 700, fontSize: theme.fontSize.sm, color: theme.colors.danger }}>
              アカウント削除
            </p>
            <p style={{ margin: 0, color: theme.colors.secondary, fontSize: theme.fontSize.xs }}>
              ハイライト・問題・投稿などすべてのデータが完全に削除されます。この操作は取り消せません。
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <Button
                variant="dangerOutline"
                onClick={function () {
                  setShowDeleteModal(true);
                }}
              >
                アカウントを削除…
              </Button>
            </div>
          </div>
        </div>
      )}
      {showDeleteModal && (
        <DeleteAccountModal
          onClose={function () {
            setShowDeleteModal(false);
          }}
          onDeleted={handleAccountDeleted}
        />
      )}
    </div>
  );
}
