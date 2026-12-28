-- 解いた日を残す表。利用者と日本時間の日付で1行。連続日数はこの表から数える。
CREATE TABLE IF NOT EXISTS user_study_days (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    study_date DATE NOT NULL,
    PRIMARY KEY (user_id, study_date)
);

-- 公開前の解答の日を移す。解き直しで上書きされた間の日は戻らない。何度流しても行は重複しない。
INSERT INTO user_study_days (user_id, study_date)
SELECT user_id, (created_at AT TIME ZONE 'Asia/Tokyo')::date FROM answers
UNION
SELECT user_id, (updated_at AT TIME ZONE 'Asia/Tokyo')::date FROM answers
ON CONFLICT (user_id, study_date) DO NOTHING;
