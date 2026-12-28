// @vitest-environment jsdom
import { AxiosError, type AxiosResponse } from "axios";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { getMe, getUser } from "./api/users";

vi.mock("./api/users", () => ({
  getMe: vi.fn(),
  getUser: vi.fn(),
  updateQuestionSettings: vi.fn(),
  deleteAccount: vi.fn(),
}));
vi.mock("./api/auth", () => ({
  signOutUser: vi.fn(),
  reauthenticateForSensitiveAction: vi.fn(),
}));
vi.mock("./components/common/ProtectedRoute", () => ({
  ProtectedRoute: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./components/system/KindleSyncBootstrap", () => ({
  KindleSyncBootstrap: () => null,
}));

const myProfile = {
  id: "user-me",
  username: "alice",
  display_name: "Alice",
  plan: "free",
  default_question_count: 3,
  following_count: 2,
  follower_count: 3,
};

function otherProfile(name: string, counts: { following_count: number; follower_count: number }) {
  return {
    id: `user-${name}`,
    username: name,
    display_name: name.toUpperCase(),
    is_following: false,
    is_me: false,
    ...counts,
  };
}

let container: HTMLDivElement;
let root: Root;

async function openPage(path: string) {
  window.history.replaceState(null, "", path);
  root = createRoot(container);
  await act(async () => root.render(<App />));
}

async function moveTo(path: string) {
  await act(async () => {
    window.history.pushState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}

function readCount(label: string) {
  const labelElement = [...container.querySelectorAll("main span")].find((span) => span.textContent === label);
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

describe("follow counts on the profile", () => {
  it("shows my own follow counts", async () => {
    vi.mocked(getMe).mockResolvedValue(myProfile);

    await openPage("/?tab=profile");

    expect(readCount("フォロー")).toBe("2");
    expect(readCount("フォロワー")).toBe("3");
  });

  it("shows the follow counts of another user, not the viewer's", async () => {
    vi.mocked(getMe).mockResolvedValue({ ...myProfile, following_count: 7, follower_count: 8 });
    vi.mocked(getUser).mockResolvedValue(otherProfile("bob", { following_count: 2, follower_count: 3 }));

    await openPage("/users/user-bob");

    expect(getUser).toHaveBeenCalledWith("user-bob");
    expect(container.textContent).toContain("@bob");
    expect(readCount("フォロー")).toBe("2");
    expect(readCount("フォロワー")).toBe("3");
  });

  it("shows zero for a user with no follows", async () => {
    vi.mocked(getUser).mockResolvedValue(otherProfile("bob", { following_count: 0, follower_count: 0 }));

    await openPage("/users/user-bob");

    expect(readCount("フォロー")).toBe("0");
    expect(readCount("フォロワー")).toBe("0");
  });
});

describe("another user's profile", () => {
  it("does not show my settings, logout or account deletion", async () => {
    vi.mocked(getUser).mockResolvedValue(otherProfile("bob", { following_count: 0, follower_count: 0 }));

    await openPage("/users/user-bob");

    expect(container.textContent).toContain("@bob");
    expect(container.textContent).not.toContain("既定の出題数");
    expect(container.textContent).not.toContain("ログアウト");
    expect(container.textContent).not.toContain("アカウント削除");
  });

  it("stays on the latest user when an earlier response arrives late", async () => {
    let answerBob: (profile: ReturnType<typeof otherProfile>) => void = () => {};
    vi.mocked(getUser).mockImplementation((userId) =>
      userId === "user-bob"
        ? new Promise((resolve) => {
            answerBob = resolve;
          })
        : Promise.resolve(otherProfile("carol", { following_count: 4, follower_count: 5 })),
    );

    await openPage("/users/user-bob");
    await moveTo("/users/user-carol");
    await act(async () => answerBob(otherProfile("bob", { following_count: 1, follower_count: 1 })));

    expect(container.textContent).toContain("@carol");
    expect(container.textContent).not.toContain("@bob");
    expect(readCount("フォロー")).toBe("4");
  });

  it("shows the same user after a reload", async () => {
    vi.mocked(getUser).mockResolvedValue(otherProfile("bob", { following_count: 0, follower_count: 0 }));
    await openPage("/users/user-bob");
    act(() => root.unmount());

    await openPage(window.location.pathname);

    expect(container.textContent).toContain("@bob");
  });

  it("changes to my profile from the menu, with no menu item selected before", async () => {
    vi.mocked(getMe).mockResolvedValue(myProfile);
    vi.mocked(getUser).mockResolvedValue(otherProfile("bob", { following_count: 0, follower_count: 0 }));
    await openPage("/users/user-bob");
    expect(container.querySelectorAll('[aria-current="page"]')).toHaveLength(0);

    await act(async () => container.querySelector<HTMLButtonElement>('aside button[aria-label="プロフィール"]')?.click());

    expect(container.textContent).toContain("@alice");
    expect(container.textContent).not.toContain("@bob");
  });

  it("replaces my own user URL with my profile", async () => {
    vi.mocked(getMe).mockResolvedValue(myProfile);
    vi.mocked(getUser).mockResolvedValue({ ...otherProfile("alice", myProfile), id: "user-me", is_me: true });
    const historyLength = window.history.length;

    await openPage("/users/user-me");

    expect(window.location.pathname + window.location.search).toBe("/?tab=profile");
    expect(window.history.length).toBe(historyLength);
    expect(container.textContent).toContain("ログアウト");
    expect(container.textContent).not.toContain("フォローする");
  });

  it("says the user is not found", async () => {
    vi.mocked(getUser).mockRejectedValue(new AxiosError("", "", undefined, undefined, { status: 404 } as AxiosResponse));

    await openPage("/users/00000000-0000-0000-0000-000000000000");

    expect(container.querySelector("main")?.textContent).toBe("見つかりません");
  });
});
