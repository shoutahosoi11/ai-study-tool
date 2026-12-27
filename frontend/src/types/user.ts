export type DefaultQuestionCount = number;

export interface PublicUserProfile {
  id: string;
  username: string;
  display_name: string;
  avatar_url?: string;
  bio?: string;
  university?: string;
  faculty?: string;
  grade?: number;
  country?: string;
}

export interface MeResponse extends PublicUserProfile {
  plan: string;
  default_question_count: DefaultQuestionCount;
}

export interface FollowCounts {
  follower_count: number;
  following_count: number;
}

export type MeProfileResponse = MeResponse & FollowCounts;

export type UserProfileResponse = PublicUserProfile &
  FollowCounts & {
    is_following: boolean;
    is_me: boolean;
  };

export type FollowListKind = "following" | "followers";

export interface FollowListUser {
  id: string;
  username: string;
  display_name: string;
  avatar_url?: string;
  is_following: boolean;
  is_me: boolean;
}

export interface FollowListResponse {
  users: FollowListUser[];
  // 続きがあるときだけ入る。
  next_cursor?: string;
}
