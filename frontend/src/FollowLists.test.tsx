// @vitest-environment jsdom
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { act, StrictMode, type ReactNode } from "react";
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

// 利用者のIDは "user-<名前>"。新しいフォローほど後ろに入る。
type Follow = { who: string; whom: string; order: number };
let follows: Follow[];
let nextOrder: number;
let deletedUsers: Set<string>;
let displayNames: Record<string, string>;
let requests: string[];
// テストが応答を遅らせたり失敗させたりするための差し込み口。
let intercept: (request: string, apply: () => unknown) => Promise<unknown>;
const originalAdapter = apiClient.defaults.adapter;

function follow(who: string, whom: string) {
  follows.push({ who, whom, order: nextOrder++ });
}

function unfollow(who: string, whom: string) {
  follows = follows.filter((item) => item.who !== who || item.whom !== whom);
}

function isFollowing(who: string, whom: string) {
  return follows.some((item) => item.who === who && item.whom === whom);
}

function publicUser(name: string) {
  return {
    id: `user-${name}`,
    username: name,
    display_name: displayNames[name] ?? name.toUpperCase(),
    is_following: isFollowing("me", name),
    is_me: name === "me",
  };
}

function profileOf(name: string) {
  return {
    ...publicUser(name),
    bio: `bio of ${name}`,
    plan: "free",
    default_question_count: 3,
    following_count: follows.filter((item) => item.who === name).length,
    follower_count: follows.filter((item) => item.whom === name).length,
  };
}

// サーバーと同じく、目印は「最後の行の値」で、次の行があるときだけ返す。
function followListOf(name: string, kind: string, cursor?: string) {
  const rows = follows
    .filter((item) => (kind === "following" ? item.who : item.whom) === name)
    .filter((item) => cursor === undefined || item.order < Number(cursor))
    .sort((left, right) => right.order - left.order);
  const page = rows.slice(0, 20);
  return {
    users: page.map((item) => publicUser(kind === "following" ? item.whom : item.who)),
    ...(rows.length > 20 ? { next_cursor: String(page[19].order) } : {}),
  };
}

function httpError(status: number, config?: InternalAxiosRequestConfig) {
  return new AxiosError("", "", config, undefined, { status, data: {} } as AxiosResponse);
}

function respond(url: string, params?: { cursor?: string }): unknown {
  const match = url.match(/^\/users\/(?:user-)?([^/]+)(?:\/(following|followers))?$/);
  if (!match) return {};
  const [, name, kind] = match;
  if (deletedUsers.has(name)) throw httpError(404);
  return kind ? followListOf(name, kind, params?.cursor) : profileOf(name);
}

let container: HTMLDivElement;
let root: Root;

async function openPage(path: string, page = <App />) {
  window.history.replaceState(null, "", path);
  root = createRoot(container);
  await act(async () => root.render(page));
}

async function moveTo(path: string) {
  await act(async () => {
    window.history.pushState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}

// ブラウザは popstate の後、画面が替わる前にスクロールを動かすことがある。browserScrollY はその位置。
async function moveInHistory(steps: -1 | 1, browserScrollY?: number) {
  await act(async () => {
    const moved = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
    window.history.go(steps);
    await moved;
    if (browserScrollY !== undefined) window.scrollTo(0, browserScrollY);
  });
}

function goBack() {
  return moveInHistory(-1);
}

async function click(element: Element | null | undefined) {
  if (!element) throw new Error("element to click is missing");
  await act(async () => (element as HTMLElement).click());
}

function findLink(text: string) {
  return [...container.querySelectorAll("main a")].find((link) => link.textContent?.includes(text));
}

function findMoreButton() {
  return [...container.querySelectorAll("main button")].find((button) => button.textContent === "More");
}

// 一覧に出ている人のユーザー名を、上から順に返す。
function readRows() {
  return [...container.querySelectorAll("main li")].map((row) => row.textContent?.split("@")[1]);
}

function readCount(label: string) {
  const labelElement = [...container.querySelectorAll("main span")].find((span) => span.textContent === label);
  return labelElement?.parentElement?.querySelector("span")?.textContent;
}

function currentPath() {
  return window.location.pathname + window.location.search;
}

// numberedNames(21, 2) は ["p21", ..., "p02"]。
function numberedNames(first: number, last: number) {
  const names: string[] = [];
  for (let number = first; number >= last; number--) names.push(`p${String(number).padStart(2, "0")}`);
  return names;
}

function followNumbered(who: string, size: number) {
  for (const name of numberedNames(size, 1).reverse()) follow(who, name);
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("scrollTo", (_x: number, y: number) => vi.stubGlobal("scrollY", y));
  vi.stubGlobal("scrollY", 0);
  follows = [];
  nextOrder = 1;
  deletedUsers = new Set();
  displayNames = {};
  requests = [];
  intercept = async (_request, apply) => apply();
  apiClient.defaults.adapter = async (config) => {
    const url = config.url ?? "";
    const request = `${config.method ?? "get"} ${url}`;
    requests.push(request);
    const data = await intercept(request, () => respond(url, config.params));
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

describe("opening a list from the counts", () => {
  beforeEach(() => {
    follow("me", "b");
    follow("me", "c");
    follow("d", "me");
    follow("g", "h");
    follow("a", "x");
    follow("y", "a");
  });

  it("shows the people I follow", async () => {
    await openPage("/?tab=profile");

    await click(findLink("フォロー"));

    expect(currentPath()).toBe("/users/user-me/following");
    expect(readRows()).toEqual(["c", "b"]);
  });

  it("shows my followers", async () => {
    await openPage("/?tab=profile");

    await click(findLink("フォロワー"));

    expect(currentPath()).toBe("/users/user-me/followers");
    expect(readRows()).toEqual(["d"]);
  });

  it.each([
    ["フォロー", ["x"]],
    ["フォロワー", ["y"]],
  ])("shows the list of another person, not mine (%s)", async (label, expected) => {
    await openPage("/users/user-a");

    await click(findLink(label));

    expect(readRows()).toEqual(expected);
  });
});

describe("a list without rows", () => {
  it("says nobody is there yet", async () => {
    await openPage("/users/user-a/followers");

    expect(container.querySelector("main")?.textContent).toContain("まだいません");
    expect([...container.querySelectorAll('main [role="status"] span')].filter((span) => !span.textContent)).toEqual([]);
    expect(findMoreButton()).toBeUndefined();
  });

  it("shows a failure, not an empty list, when the first load fails", async () => {
    intercept = async () => {
      throw httpError(500);
    };

    await openPage("/users/user-a/followers");

    expect(container.querySelector("main")?.textContent).toContain("一覧の取得に失敗しました");
    expect(container.querySelector("main")?.textContent).not.toContain("まだいません");
    expect(container.querySelector('main [aria-label="読み込み中"]')).toBeNull();
  });

  it("shows that it is loading until the response arrives", async () => {
    intercept = () => new Promise(() => {});

    await openPage("/users/user-a/followers");

    expect(container.querySelector('main [aria-label="読み込み中"]')).not.toBeNull();
    expect(container.querySelector("main")?.textContent).not.toContain("まだいません");
  });

  it("says a missing user is not found", async () => {
    deletedUsers.add("gone");

    await openPage("/users/user-gone/following");

    expect(container.querySelector("main")?.textContent).toContain("見つかりません");
    expect(container.querySelector("main")?.textContent).not.toContain("まだいません");
  });
});

describe("moving from a list", () => {
  it("opens the profile of the pressed name and leaves the list", async () => {
    follow("me", "b");
    follow("b", "x");
    await openPage("/users/user-me/following");

    await click(findLink("@b"));

    expect(currentPath()).toBe("/users/user-b");
    expect(container.textContent).toContain("bio of b");
    expect(readCount("フォロー")).toBe("1");
    expect(readCount("フォロワー")).toBe("1");
    expect(readRows()).toEqual([]);
  });

  it("opens my own profile with settings when my name is pressed in another person's list", async () => {
    follow("me", "a");
    await openPage("/users/user-a/followers");

    await click(findLink("@me"));

    expect(currentPath()).toBe("/?tab=profile");
    expect(container.textContent).toContain("既定の出題数");
    expect(container.textContent).toContain("ログアウト");
  });

  it("shows a failure for a person who left while the list was open", async () => {
    follow("me", "b");
    await openPage("/users/user-me/following");
    deletedUsers.add("b");

    await click(findLink("@b"));

    expect(container.querySelector("main")?.textContent).toBe("見つかりません");
  });

  it("shows the username in the name's place when the display name is empty", async () => {
    follow("me", "b");
    displayNames.b = "";
    await openPage("/users/user-me/following");

    expect(findLink("@b")?.querySelector("strong")?.textContent).toBe("b");

    await click(findLink("@b"));
    expect(currentPath()).toBe("/users/user-b");
  });

  it("returns to the profile that opened the list", async () => {
    follow("a", "x");
    await openPage("/users/user-a");
    await click(findLink("フォロー"));

    await goBack();

    expect(currentPath()).toBe("/users/user-a");
    expect(container.textContent).toContain("bio of a");
    expect(readRows()).toEqual([]);
  });
});

describe("reading more", () => {
  it("adds the rest once and then hides the button", async () => {
    followNumbered("me", 21);
    await openPage("/users/user-me/following");
    expect(readRows()).toEqual(numberedNames(21, 2));

    await click(findMoreButton());

    expect(readRows()).toEqual(numberedNames(21, 1));
    expect(findMoreButton()).toBeUndefined();
  });

  it("does not offer more when exactly one page exists", async () => {
    followNumbered("me", 20);

    await openPage("/users/user-me/following");

    expect(readRows()).toHaveLength(20);
    expect(findMoreButton()).toBeUndefined();
  });

  it.each([
    ["three shown people", ["p25", "p15", "p10"]],
    ["the last shown person", ["p06"]],
  ])("keeps the rows and skips nobody after unfollowing %s", async (_who, unfollowed) => {
    followNumbered("me", 25);
    await openPage("/users/user-me/following");
    for (const name of unfollowed) unfollow("me", name);

    await click(findMoreButton());

    expect(readRows()).toEqual(numberedNames(25, 1));
  });

  it("shows nobody twice when a new follower arrives in between", async () => {
    for (const name of numberedNames(21, 1).reverse()) follow(name, "me");
    await openPage("/users/user-me/followers");
    follow("new", "me");

    await click(findMoreButton());

    expect(readRows()).toEqual(numberedNames(21, 1));
  });

  it("adds the next page once when pressed twice before the response", async () => {
    followNumbered("me", 21);
    await openPage("/users/user-me/following");
    const moreButton = findMoreButton() as HTMLElement;

    await act(async () => {
      moreButton.click();
      moreButton.click();
    });

    expect(readRows()).toEqual(numberedNames(21, 1));
  });

  it("keeps the rows when it fails, and can be pressed again", async () => {
    followNumbered("me", 21);
    await openPage("/users/user-me/following");
    intercept = async () => {
      throw httpError(500);
    };

    await click(findMoreButton());

    expect(readRows()).toEqual(numberedNames(21, 2));
    expect(container.querySelector("main")?.textContent).toContain("一覧の取得に失敗しました");

    intercept = async (_request, apply) => apply();
    await click(findMoreButton());

    expect(readRows()).toEqual(numberedNames(21, 1));
    expect(container.querySelector("main")?.textContent).not.toContain("一覧の取得に失敗しました");
  });
});

describe("a late response", () => {
  // 指定した要求だけ、answer を呼ぶまで応答を返さない。
  function holdResponse(heldRequest: string) {
    const held = { answer: () => {} };
    intercept = (request, apply) =>
      request === heldRequest
        ? new Promise((resolve) => {
            held.answer = () => resolve(apply());
          })
        : Promise.resolve(apply());
    return held;
  }

  it("of the following list does not appear in the follower list", async () => {
    follow("a", "x");
    follow("y", "a");
    const following = holdResponse("get /users/user-a/following");
    await openPage("/users/user-a/following");

    await moveTo("/users/user-a/followers");
    await act(async () => following.answer());

    expect(readRows()).toEqual(["y"]);
  });

  it("of the next page does not appear in the list of another person", async () => {
    followNumbered("a", 21);
    follow("b", "x");
    await openPage("/users/user-a/following");
    const nextPage = holdResponse("get /users/user-a/following");
    await click(findMoreButton());

    await moveTo("/users/user-b/following");
    await act(async () => nextPage.answer());

    expect(readRows()).toEqual(["x"]);
    expect(findMoreButton()).toBeUndefined();
  });
});

describe("going from one person's list to another person's list", () => {
  it("shows only the last person's name, counts and rows", async () => {
    follow("b", "c");
    followNumbered("c", 21);
    await openPage("/users/user-b");
    await click(findLink("フォロー"));

    await click(findLink("@c"));

    expect(container.textContent).toContain("bio of c");
    expect(container.textContent).not.toContain("bio of b");
    expect(readCount("フォロー")).toBe("21");
    expect(readCount("フォロワー")).toBe("1");

    await click(findLink("フォロー"));
    await click(findMoreButton());

    expect(currentPath()).toBe("/users/user-c/following");
    expect(readRows()).toEqual(numberedNames(21, 1));
  });
});

describe("returning to a list", () => {
  async function openListOf40From45() {
    followNumbered("me", 45);
    await openPage("/?tab=profile");
    await click(findLink("フォロー"));
    await click(findMoreButton());
  }

  it("restores the rows and the scroll position, and can read more", async () => {
    await openListOf40From45();
    window.scrollTo(0, 1234);

    await click(findLink("@p11"));
    expect(container.textContent).toContain("bio of p11");
    window.scrollTo(0, 0);
    requests = [];
    await goBack();

    expect(readRows()).toEqual(numberedNames(45, 6));
    expect(window.scrollY).toBe(1234);
    expect(requests).toEqual([]);

    await click(findMoreButton());
    expect(readRows()).toEqual(numberedNames(45, 1));
  });

  it("restores the position when it was left with the browser's back and opened with forward", async () => {
    await openListOf40From45();
    window.scrollTo(0, 1234);

    await moveInHistory(-1, 0);
    expect(currentPath()).toBe("/?tab=profile");
    await moveInHistory(1, 0);

    expect(readRows()).toEqual(numberedNames(45, 6));
    expect(window.scrollY).toBe(1234);
  });

  it("restores the position again after going back, forward and back", async () => {
    await openListOf40From45();
    window.scrollTo(0, 1234);
    await click(findLink("@p11"));
    await moveInHistory(-1, 0);
    expect(window.scrollY).toBe(1234);

    await moveInHistory(1, 0);
    expect(container.textContent).toContain("bio of p11");
    await moveInHistory(-1, 0);

    expect(window.scrollY).toBe(1234);
  });

  it("reads again from the top when the count is pressed again", async () => {
    await openListOf40From45();
    window.scrollTo(0, 1234);
    await goBack();
    follow("me", "new");

    await click(findLink("フォロー"));

    expect(readRows()).toEqual(["new", ...numberedNames(45, 27)]);
    expect(window.scrollY).toBe(0);
  });
});

describe("under StrictMode, where effects run twice", () => {
  const strictApp = (
    <StrictMode>
      <App />
    </StrictMode>
  );

  it("does not add rows twice and still restores the list", async () => {
    followNumbered("me", 45);
    await openPage("/users/user-me/following", strictApp);
    expect(readRows()).toEqual(numberedNames(45, 26));

    await click(findMoreButton());
    expect(readRows()).toEqual(numberedNames(45, 6));

    window.scrollTo(0, 1234);
    await click(findLink("@p11"));
    window.scrollTo(0, 0);
    await goBack();

    expect(readRows()).toEqual(numberedNames(45, 6));
    expect(window.scrollY).toBe(1234);
  });
});
