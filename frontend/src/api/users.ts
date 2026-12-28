import { apiClient } from "./client";
import type {
  FollowListKind,
  FollowListResponse,
  MeProfileResponse,
  MeResponse,
  UserProfileResponse,
} from "../types/user";

export async function signUpBackendUser(username: string): Promise<MeResponse> {
  const res = await apiClient.post<MeResponse>("/users/signup", { username });
  return res.data;
}

export async function getMe(): Promise<MeProfileResponse> {
  const res = await apiClient.get<MeProfileResponse>("/users/me");
  return res.data;
}

export async function getUser(userId: string): Promise<UserProfileResponse> {
  const res = await apiClient.get<UserProfileResponse>(`/users/${encodeURIComponent(userId)}`);
  return res.data;
}

export async function followUser(userId: string): Promise<void> {
  await apiClient.post(`/users/${encodeURIComponent(userId)}/follow`);
}

export async function unfollowUser(userId: string): Promise<void> {
  await apiClient.delete(`/users/${encodeURIComponent(userId)}/follow`);
}

export async function fetchFollowList(
  userId: string,
  kind: FollowListKind,
  cursor?: string,
): Promise<FollowListResponse> {
  const res = await apiClient.get<FollowListResponse>(`/users/${encodeURIComponent(userId)}/${kind}`, {
    params: { limit: 20, cursor },
  });
  return res.data;
}

export async function updateQuestionSettings(defaultQuestionCount: number): Promise<MeResponse> {
  const res = await apiClient.put<MeResponse>("/users/me/question-settings", {
    default_question_count: defaultQuestionCount,
  });
  return res.data;
}

// 事前に reauthenticateForSensitiveAction で再認証しておくこと
// （サーバーは5分以内の再ログインを要求する）。
export async function deleteAccount(): Promise<void> {
  await apiClient.delete("/users/me");
}
