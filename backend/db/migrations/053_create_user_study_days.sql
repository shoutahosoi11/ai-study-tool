-- Days on which a user answered a question: one row per user and Tokyo date. The streak is counted from this table.
CREATE TABLE IF NOT EXISTS user_study_days (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    study_date DATE NOT NULL,
    PRIMARY KEY (user_id, study_date)
);

-- Copy the days of earlier answers. Days between the first and the last answer to a question are lost. Safe to run again.
INSERT INTO user_study_days (user_id, study_date)
SELECT user_id, (created_at AT TIME ZONE 'Asia/Tokyo')::date FROM answers
UNION
SELECT user_id, (updated_at AT TIME ZONE 'Asia/Tokyo')::date FROM answers
ON CONFLICT (user_id, study_date) DO NOTHING;
