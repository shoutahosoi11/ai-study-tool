import { useEffect, useState } from "react";
import { getStudyStats } from "../../api/users";
import { Spinner } from "../../components/common/Spinner";
import { theme } from "../../theme";
import type { StudyStats } from "../../types/user";

export function StudyStatsSummary() {
  const [studyStats, setStudyStats] = useState<StudyStats | null>(null);
  const [error, setError] = useState("");

  useEffect(function () {
    let ignore = false;
    getStudyStats()
      .then(function (res) {
        if (!ignore) {
          setStudyStats(res);
        }
      })
      .catch(function () {
        if (!ignore) {
          setError("今日の問題数と連続日数の取得に失敗しました");
        }
      });
    return function () {
      ignore = true;
    };
  }, []);

  if (error) {
    return <p style={{ margin: 0, color: theme.colors.danger, fontSize: theme.fontSize.sm }}>{error}</p>;
  }

  if (!studyStats) {
    return (
      <div>
        <Spinner />
      </div>
    );
  }

  return (
    <div style={{ display: "flex", gap: theme.spacing.xl, fontSize: theme.fontSize.sm }}>
      <span>今日 {studyStats.today_solved_count}問</span>
      <span>{studyStats.streak_days}日連続</span>
    </div>
  );
}
