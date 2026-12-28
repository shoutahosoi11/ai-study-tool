export type DefaultQuestionCount = number;

export interface MeResponse {
  id: string;
  username: string;
  display_name: string;
  avatar_url?: string;
  bio?: string;
  university?: string;
  faculty?: string;
  grade?: number;
  country?: string;
  plan: string;
  default_question_count: DefaultQuestionCount;
}

// GET /users/me/study-stats の応答。
export interface StudyStats {
  today_solved_count: number;
  streak_days: number;
}
