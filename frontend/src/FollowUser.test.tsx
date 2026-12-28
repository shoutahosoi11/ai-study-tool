// @vitest-environment jsdom
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { apiClient } from "./api/client";
import { clearFollowLists } from "./hooks/useFollowListStore";

vi.mock("./api/auth", () => ({
  getIdToken: vi.fn(async () => null),
  getStoredCSRFToken: vi.fn(() => ""),
  createWebSession: vi.fn(),
  signOutUser: vi.fn(),
  reauthenticateForSensitiveAction: vi.fn(),
}));
vi.mock("./components/common/ProtectedRoute", () => ({
  ProtectedRoute: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./components/system/KindleSyncBootstrap", () => ({
  KindleSyncBootstrap: () => null,
}));

const ME = "user-me";
const BOB = "user-bob";
const CAROL = "user-carol";
const names: Record<string, string> = { [ME]: "alice", [BOB]: "bob", [CAROL]: "carol" };

function post(userId: string, body: string) {
  return {
    id: `post-of-${userId}`,
    user_id: userId,
    body,
    type: "text",
    question_count: 0,
    repost_count: 0,
    like_count: 0,
    comment_count: 0,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    score: 0,
    username: names[userId],
    display_name: names[userId].toUpperCase(),
  };
}

// "who>whom"
let follows: Set<string>;
let requests: string[];
// テストが応答を遅らせたり失敗させたりするための差し込み口。
let intercept: (request: string, apply: () => unknown) => Promise<unknown>;
const originalAdapter = apiClient.defaults.adapter;

function profileOf(userId: string) {
  return {
    id: userId,
    username: names[userId],
    display_name: names[userId].toUpperCase(),
    plan: "free",
    default_question_count: 3,
    following_count: [...follows].filter((follow) => follow.startsWith(`${userId}>`)).length,
    follower_count: [...follows].filter((follow) => follow.endsWith(`>${userId}`)).length,
    is_following: follows.has(`${ME}>${userId}`),
    is_me: userId === ME,
  };
}

function respond(method: string, url: string): unknown {
  if (url === "/posts/timeline") {
    return { posts: [post(BOB, "bob studied"), post(ME, "alice studied")], limit: 20, offset: 0 };
  }
  const follow = url.match(/^\/users\/([^/]+)\/follow$/);
  if (follow) {
    if (method === "post") follows.add(`${ME}>${follow[1]}`);
    if (method === "delete") follows.delete(`${ME}>${follow[1]}`);
    return {};
  }
  if (url.endsWith("/comments")) return { comments: [] };
  const user = url.match(/^\/users\/([^/]+)$/);
  if (user) return profileOf(user[1] === "me" ? ME : user[1]);
  return {};
}

function httpError(status: number, config?: InternalAxiosRequestConfig) {
  return new AxiosError("", "", config, undefined, { status, data: {} } as AxiosResponse);
}

let container: HTMLDivElement;
let root: Root;

async function openPage(path: string) {
  window.history.replaceState(null, "", path);
  root = createRoot(container);
  await act(async () => root.render(<App />));
}

async function reload() {
  act(() => root.unmount());
  await openPage(window.location.pathname + window.location.search);
}

async function moveTo(path: string) {
  await act(async () => {
    window.history.pushState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}

async function click(element: Element | null | undefined) {
  if (!element) throw new Error("element to click is missing");
  await act(async () => (element as HTMLElement).click());
}

function findButton(label: string, within: ParentNode = container) {
  return [...within.querySelectorAll("button")].find((button) => button.textContent === label);
}

function findLink(text: string) {
  return [...container.querySelectorAll("a")].find((link) => link.textContent?.includes(text));
}

function readCount(label: string) {
  const labelElement = [...container.querySelectorAll("main span")].find((span) => span.textContent === label);
  return labelElement?.parentElement?.querySelector("span")?.textContent;
}

function currentPath() {
  return window.location.pathname + window.location.search;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  follows = new Set();
  requests = [];
  intercept = async (_request, apply) => apply();
  apiClient.defaults.adapter = async (config) => {
    const method = config.method ?? "get";
    const url = config.url ?? "";
    const request = `${method} ${url}`;
    requests.push(request);
    const data = await intercept(request, () => respond(method, url));
    return { data, status: 200, statusText: "OK", headers: {}, config };
  };
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  clearFollowLists();
  apiClient.defaults.adapter = originalAdapter;
  vi.unstubAllGlobals();
});

describe("moving to a profile from the timeline", () => {
  it("opens the author's profile, not the post detail, when the name is pressed", async () => {
    await openPage("/");

    await click(findLink("@bob"));

    expect(currentPath()).toBe(`/users/${BOB}`);
    expect(container.textContent).toContain("@bob");
    expect(container.textContent).not.toContain("投稿の詳細");
  });
});

describe("my own name on the timeline", () => {
  it("opens my profile with settings and no follow button", async () => {
    await openPage("/");

    await click(findLink("@alice"));

    expect(currentPath()).toBe("/?tab=profile");
    expect(container.textContent).toContain("既定の出題数");
    expect(findButton("フォローする")).toBeUndefined();
    expect(findButton("フォロー中")).toBeUndefined();
  });
});

describe("opening the post detail from the timeline", () => {
  function findDetailOpener(matches: (button: HTMLButtonElement) => boolean) {
    return [...container.querySelectorAll<HTMLButtonElement>('button[aria-label="BOB の投稿詳細を開く"]')].find(matches);
  }

  it("still opens from the body, without moving to the profile", async () => {
    await openPage("/");

    await click(findDetailOpener((button) => button.textContent === "bob studied"));

    expect(container.textContent).toContain("投稿の詳細");
    expect(currentPath()).toBe("/");
  });

  it("still opens from the posted date", async () => {
    await openPage("/");

    await click(findDetailOpener((button) => button.querySelector("time") !== null));

    expect(container.textContent).toContain("投稿の詳細");
    expect(currentPath()).toBe("/");
  });
});

describe("following from another user's profile", () => {
  it("follows, counts one more follower, and stays after a reload", async () => {
    await openPage(`/users/${BOB}`);

    await click(findButton("フォローする"));

    expect(requests).toContain(`post /users/${BOB}/follow`);
    expect(findButton("フォロー中")).toBeDefined();
    expect(readCount("フォロワー")).toBe("1");
    expect(readCount("フォロー")).toBe("0");

    await reload();

    expect(findButton("フォロー中")).toBeDefined();
    expect(readCount("フォロワー")).toBe("1");
  });
});

describe("unfollowing", () => {
  function findDialog() {
    return container.querySelector<HTMLElement>('[role="dialog"]');
  }

  async function openFollowedProfile() {
    follows.add(`${ME}>${BOB}`);
    await openPage(`/users/${BOB}`);
  }

  it("asks first, then unfollows and counts one follower less", async () => {
    await openFollowedProfile();

    await click(findButton("フォロー中"));

    expect(findDialog()?.textContent).toContain("BOBさんのフォローを解除しますか？");
    expect(requests).not.toContain(`delete /users/${BOB}/follow`);

    await click(findButton("解除", findDialog()!));

    expect(requests).toContain(`delete /users/${BOB}/follow`);
    expect(findDialog()).toBeNull();
    expect(findButton("フォローする")).toBeDefined();
    expect(readCount("フォロワー")).toBe("0");
  });
  it("changes nothing when cancelled", async () => {
    await openFollowedProfile();
    await click(findButton("フォロー中"));

    await click(findButton("キャンセル", findDialog()!));

    expect(findDialog()).toBeNull();
    expect(requests).not.toContain(`delete /users/${BOB}/follow`);
    expect(findButton("フォロー中")).toBeDefined();
    expect(readCount("フォロワー")).toBe("1");
  });
  it("closes on Esc without unfollowing and returns the focus to the button", async () => {
    await openFollowedProfile();
    const followingButton = findButton("フォロー中")!;
    followingButton.focus();
    await click(followingButton);
    expect(findDialog()?.contains(document.activeElement)).toBe(true);

    await act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });

    expect(findDialog()).toBeNull();
    expect(document.activeElement).toBe(followingButton);
    expect(requests).not.toContain(`delete /users/${BOB}/follow`);
    expect(findButton("フォロー中")).toBeDefined();
  });
  async function pressEscape() {
    await act(async () => {
      findDialog()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
  }

  it("closes when the background is pressed, not when the panel is pressed", async () => {
    await openFollowedProfile();
    await click(findButton("フォロー中"));

    await click(findDialog()!.querySelector("h3"));
    expect(findDialog()).not.toBeNull();

    await click(findDialog());
    expect(findDialog()).toBeNull();
    expect(requests).not.toContain(`delete /users/${BOB}/follow`);
  });

  it("cannot be closed while the request is running", async () => {
    intercept = (request, apply) =>
      request.startsWith("delete ") ? new Promise(() => {}) : Promise.resolve(apply());
    await openFollowedProfile();
    await click(findButton("フォロー中"));
    const cancelButton = findButton("キャンセル", findDialog()!)!;

    await click(findButton("解除", findDialog()!));

    expect(cancelButton.disabled).toBe(true);
    await pressEscape();
    await click(findDialog());
    expect(findDialog()).not.toBeNull();
    expect(requests.filter((request) => request.startsWith("delete "))).toHaveLength(1);
    expect([...findDialog()!.querySelectorAll("button")].every((button) => button.disabled)).toBe(true);
  });

  it("stays open with the failure when unfollowing fails, and can be tried again", async () => {
    await openFollowedProfile();
    intercept = async (request, apply) => {
      if (request.startsWith("delete ")) throw httpError(500);
      return apply();
    };
    await click(findButton("フォロー中"));

    await click(findButton("解除", findDialog()!));

    expect(findDialog()?.querySelector('[role="alert"]')?.textContent).toBe("フォローの更新に失敗しました");
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(findButton("フォロー中")).toBeDefined();
    expect(readCount("フォロワー")).toBe("1");

    intercept = async (_request, apply) => apply();
    await click(findButton("解除", findDialog()!));

    expect(findDialog()).toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(readCount("フォロワー")).toBe("0");
  });

  it("does not keep the failure after the confirmation is closed", async () => {
    await openFollowedProfile();
    intercept = async (request, apply) => {
      if (request.startsWith("delete ")) throw httpError(500);
      return apply();
    };
    await click(findButton("フォロー中"));
    await click(findButton("解除", findDialog()!));

    await click(findButton("キャンセル", findDialog()!));

    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  // jsdom は Tab でフォーカスを動かさない。戻り値は、ブラウザが裏の画面へフォーカスを動かせるかどうか。
  async function pressTab(shiftKey = false) {
    const event = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
    await act(async () => {
      document.activeElement!.dispatchEvent(event);
    });
    return !event.defaultPrevented;
  }

  it.each([
    ["Tab", false],
    ["Shift+Tab", true],
  ])("moves the focus only between the two buttons of the confirmation with %s", async (_key, shiftKey) => {
    await openFollowedProfile();
    await click(findButton("フォロー中"));
    const cancelButton = findButton("キャンセル", findDialog()!);
    const unfollowButton = findButton("解除", findDialog()!);
    expect(document.activeElement).toBe(cancelButton);

    expect(await pressTab(shiftKey)).toBe(false);
    expect(document.activeElement).toBe(unfollowButton);

    expect(await pressTab(shiftKey)).toBe(false);
    expect(document.activeElement).toBe(cancelButton);
  });

  it("keeps the focus in the confirmation while the request is running and after it fails", async () => {
    let fail = () => {};
    intercept = (request, apply) =>
      request.startsWith("delete ")
        ? new Promise((_resolve, reject) => {
            fail = () => reject(httpError(500));
          })
        : Promise.resolve(apply());
    await openFollowedProfile();
    await click(findButton("フォロー中"));

    findButton("解除", findDialog()!)!.focus();
    await click(findButton("解除", findDialog()!));

    // 押せなくなったボタンに残すと、ブラウザがフォーカスを裏の画面に移す。
    expect(document.activeElement).toBe(findDialog());
    expect(await pressTab()).toBe(false);
    expect(await pressTab(true)).toBe(false);
    expect(document.activeElement).toBe(findDialog());

    await act(async () => fail());
    expect(await pressTab()).toBe(false);
    expect(document.activeElement).toBe(findButton("キャンセル", findDialog()!));
  });

  it("closes on Esc even after the focus has left the confirmation", async () => {
    await openFollowedProfile();
    await click(findButton("フォロー中"));
    // ブラウザは、disabled になったボタンからフォーカスを body に移す（jsdom は移さない）。
    (document.activeElement as HTMLElement).blur();

    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });

    expect(findDialog()).toBeNull();
  });
});

describe("a late follow response", () => {
  it("does not change the profile of the next person", async () => {
    let answerBob: () => void = () => {};
    intercept = (request, apply) =>
      request === `post /users/${BOB}/follow`
        ? new Promise((resolve) => {
            answerBob = () => resolve(apply());
          })
        : Promise.resolve(apply());
    await openPage(`/users/${BOB}`);
    await click(findButton("フォローする"));

    await moveTo(`/users/${CAROL}`);
    await act(async () => answerBob());

    expect(container.textContent).toContain("@carol");
    expect(findButton("フォローする")).toBeDefined();
    expect(readCount("フォロワー")).toBe("0");
    expect(readCount("フォロー")).toBe("0");
  });
});

describe("a follow that fails", () => {
  function failFollowWith(status: number) {
    intercept = async (request, apply) => {
      if (request.endsWith("/follow")) throw httpError(status);
      return apply();
    };
  }

  function expectUnchangedWithError() {
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("フォローの更新に失敗しました");
    expect(findButton("フォローする")?.disabled).toBe(false);
    expect(readCount("フォロワー")).toBe("0");
  }

  it("cannot be pressed again while the request is running", async () => {
    intercept = (request, apply) =>
      request.endsWith("/follow") ? new Promise(() => {}) : Promise.resolve(apply());
    await openPage(`/users/${BOB}`);
    const button = findButton("フォローする")!;

    await click(button);

    expect(button.disabled).toBe(true);
  });

  it("keeps the button and the counts, shows the failure and can be pressed again", async () => {
    failFollowWith(500);
    await openPage(`/users/${BOB}`);

    await click(findButton("フォローする"));

    expectUnchangedWithError();

    intercept = async (_request, apply) => apply();
    await click(findButton("フォローする"));

    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(findButton("フォロー中")).toBeDefined();
    expect(readCount("フォロワー")).toBe("1");
  });
});

describe("pressing follow", () => {
  it("sends the request at once, without a confirmation", async () => {
    await openPage(`/users/${BOB}`);

    await click(findButton("フォローする"));

    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(requests).toContain(`post /users/${BOB}/follow`);
  });
});

describe("follow state that differs between the screen and the server", () => {
  it("counts one follower only when a follow is sent again after a timeout", async () => {
    intercept = async (request, apply) => {
      const data = apply();
      if (request.endsWith("/follow")) throw new AxiosError("timeout of 30000ms exceeded", "ECONNABORTED");
      return data;
    };
    await openPage(`/users/${BOB}`);
    await click(findButton("フォローする"));
    expect(findButton("フォローする")).toBeDefined();

    intercept = async (_request, apply) => apply();
    await click(findButton("フォローする"));

    expect(findButton("フォロー中")).toBeDefined();
    expect(readCount("フォロワー")).toBe("1");
    await reload();
    expect(readCount("フォロワー")).toBe("1");
  });

  it("succeeds in unfollowing a user already unfollowed elsewhere, without counting down twice", async () => {
    follows.add(`${ME}>${BOB}`);
    follows.add(`${CAROL}>${BOB}`);
    await openPage(`/users/${BOB}`);
    follows.delete(`${ME}>${BOB}`);

    await click(findButton("フォロー中"));
    await click(findButton("解除"));

    expect(findButton("フォローする")).toBeDefined();
    expect(readCount("フォロワー")).toBe("1");
    await reload();
    expect(readCount("フォロワー")).toBe("1");
  });

  it.each([
    ["the user has deleted the account", 404],
    ["the daily limit is reached", 429],
  ])("does not show the user as followed when %s", async (_reason, status) => {
    await openPage(`/users/${BOB}`);
    intercept = async (request, apply) => {
      if (request.endsWith("/follow")) throw httpError(status);
      return apply();
    };

    await click(findButton("フォローする"));

    expect(container.querySelector('[role="alert"]')?.textContent).toBe("フォローの更新に失敗しました");
    expect(findButton("フォロー中")).toBeUndefined();
    expect(findButton("フォローする")).toBeDefined();
    expect(readCount("フォロワー")).toBe("0");
  });
});
