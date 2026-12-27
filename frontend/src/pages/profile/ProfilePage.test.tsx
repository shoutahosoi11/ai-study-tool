// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMe, updateQuestionSettings } from "../../api/users";
import { ProfilePage } from "./ProfilePage";

vi.mock("../../api/users", () => ({
  getMe: vi.fn(),
  getUser: vi.fn(),
  updateQuestionSettings: vi.fn(),
  deleteAccount: vi.fn(),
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

function readCount(label: string) {
  const labelElement = [...container.querySelectorAll("span")].find((span) => span.textContent === label);
  return labelElement?.parentElement?.querySelector("span")?.textContent;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("ProfilePage follow counts", () => {
  it("keeps the follow counts after the question settings are saved", async () => {
    vi.mocked(getMe).mockResolvedValue({ ...savedProfile, following_count: 2, follower_count: 3 });
    vi.mocked(updateQuestionSettings).mockResolvedValue({ ...savedProfile, default_question_count: 5 });
    await openProfile();

    const saveButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "保存");
    await act(async () => saveButton?.click());

    expect(container.textContent).toContain("既定の出題数を保存しました");
    expect(readCount("フォロー")).toBe("2");
    expect(readCount("フォロワー")).toBe("3");
  });
});
