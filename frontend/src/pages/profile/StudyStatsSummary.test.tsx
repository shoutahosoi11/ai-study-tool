// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../../api/client";
import type { StudyStats } from "../../types/user";
import { ProfilePage } from "./ProfilePage";

vi.mock("../../api/client", () => ({
  apiClient: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));
vi.mock("../../api/auth", () => ({
  signOutUser: vi.fn(),
  reauthenticateForSensitiveAction: vi.fn(),
}));

const savedProfile = {
  id: "user-1",
  username: "alice",
  display_name: "Alice",
  plan: "free",
  default_question_count: 3,
};

let container: HTMLDivElement;
let root: Root;

function answerApiRequests(loadStudyStats: () => Promise<{ data: StudyStats }>) {
  vi.mocked(apiClient.get).mockImplementation(async (url) => {
    if (url === "/users/me") return { data: savedProfile };
    if (url === "/users/me/study-stats") return loadStudyStats();
    throw new Error(`unexpected GET ${url}`);
  });
}

async function openProfile() {
  root = createRoot(container);
  await act(async () => {
    root.render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
    );
  });
}

function findButton(label: string) {
  return [...container.querySelectorAll("button")].find((button) => button.textContent === label);
}

async function selectQuestionCountAndSave(count: number) {
  const select = container.querySelector("select")!;
  await act(async () => {
    select.value = String(count);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => findButton("保存")?.click());
}

function countStudyStatsRequests() {
  return vi.mocked(apiClient.get).mock.calls.filter(([url]) => url === "/users/me/study-stats").length;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("ProfilePage study stats", () => {
  it("shows the questions solved today and the streak days", async () => {
    answerApiRequests(async () => ({ data: { today_solved_count: 3, streak_days: 5 } }));
    await openProfile();

    expect(container.textContent).toContain("今日 3問");
    expect(container.textContent).toContain("5日連続");
  });

  it("shows zero when no question is solved today or in a row", async () => {
    answerApiRequests(async () => ({ data: { today_solved_count: 0, streak_days: 0 } }));
    await openProfile();

    expect(container.textContent).toContain("今日 0問");
    expect(container.textContent).toContain("0日連続");
  });

  it("shows the error only in the study stats place when loading them fails", async () => {
    answerApiRequests(async () => {
      throw new Error("network error");
    });
    await openProfile();

    expect(container.textContent).toContain("今日の問題数と連続日数の取得に失敗しました");
    expect(container.textContent).not.toMatch(/今日 \d+問|\d+日連続/);
    expect(container.textContent).toContain("Alice");
    expect(container.querySelector("select")).not.toBeNull();
    expect(findButton("ログアウト")?.disabled).toBe(false);
  });

  it("shows the values when the profile is opened again after a failure", async () => {
    answerApiRequests(async () => {
      throw new Error("network error");
    });
    await openProfile();
    act(() => root.unmount());

    answerApiRequests(async () => ({ data: { today_solved_count: 3, streak_days: 5 } }));
    await openProfile();

    expect(container.textContent).not.toContain("今日の問題数と連続日数の取得に失敗しました");
    expect(container.textContent).toContain("今日 3問");
    expect(container.textContent).toContain("5日連続");
  });

  it("shows only the spinner in the study stats place while loading", async () => {
    answerApiRequests(() => new Promise(() => {}));
    await openProfile();

    expect(container.querySelector('[style*="animation: spin"]')).not.toBeNull();
    expect(container.textContent).not.toMatch(/今日 \d+問|\d+日連続/);
    expect(container.textContent).not.toContain("今日の問題数と連続日数の取得に失敗しました");
    expect(container.textContent).toContain("Alice");
  });

  it("keeps the values after the question count is saved", async () => {
    answerApiRequests(async () => ({ data: { today_solved_count: 3, streak_days: 5 } }));
    vi.mocked(apiClient.put).mockResolvedValue({ data: { ...savedProfile, default_question_count: 5 } });
    await openProfile();

    await selectQuestionCountAndSave(5);

    expect(container.textContent).toContain("既定の出題数を保存しました");
    expect(container.textContent).toContain("今日 3問");
    expect(container.textContent).toContain("5日連続");
    expect(countStudyStatsRequests()).toBe(1);
  });

  it("keeps the values when saving the question count fails", async () => {
    answerApiRequests(async () => ({ data: { today_solved_count: 3, streak_days: 5 } }));
    vi.mocked(apiClient.put).mockRejectedValue(new Error("network error"));
    await openProfile();

    await selectQuestionCountAndSave(5);

    expect(container.textContent).toContain("既定の出題数の保存に失敗しました");
    expect(container.textContent).toContain("今日 3問");
    expect(container.textContent).toContain("5日連続");
    expect(container.textContent).not.toContain("今日の問題数と連続日数の取得に失敗しました");
    expect(countStudyStatsRequests()).toBe(1);
  });

  it("does not change the values when midnight passes while the screen is open", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T23:59:00+09:00") });
    answerApiRequests(async () => ({ data: { today_solved_count: 3, streak_days: 5 } }));
    await openProfile();

    answerApiRequests(async () => ({ data: { today_solved_count: 0, streak_days: 5 } }));
    await act(async () => vi.advanceTimersByTimeAsync(2 * 60 * 1000));

    expect(container.textContent).toContain("今日 3問");
    expect(container.textContent).toContain("5日連続");
    expect(countStudyStatsRequests()).toBe(1);
  });

  it("shows the values of the new day when the profile is opened again", async () => {
    answerApiRequests(async () => ({ data: { today_solved_count: 3, streak_days: 5 } }));
    await openProfile();
    act(() => root.unmount());

    answerApiRequests(async () => ({ data: { today_solved_count: 0, streak_days: 5 } }));
    await openProfile();

    expect(container.textContent).toContain("今日 0問");
    expect(container.textContent).toContain("5日連続");
  });
});
