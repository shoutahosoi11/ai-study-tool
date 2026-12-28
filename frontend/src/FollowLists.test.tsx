// @vitest-environment jsdom
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { act, StrictMode, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { apiClient } from "./api/client";
import { currentTab } from "./components/layout/navigation";
import { EmptyState } from "./components/timeline/EmptyState";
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

function respond(method: string, url: string, params?: { cursor?: string }): unknown {
  const followMatch = url.match(/^\/users\/user-([^/]+)\/follow$/);
  if (followMatch) {
    const [, name] = followMatch;
    if (method === "post" && !isFollowing("me", name)) follow("me", name);
    if (method === "delete") unfollow("me", name);
    return {};
  }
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
  return [...container.querySelectorAll("main li")].map((row) => row.querySelector("a")?.textContent?.split("@")[1]);
}

function findRow(name: string) {
  return [...container.querySelectorAll("main li")].find(
    (row) => row.querySelector("a")?.textContent?.split("@")[1] === name,
  );
}

function findRowButton(name: string) {
  return findRow(name)?.querySelector("button");
}

// 一覧の行のボタンの文言を、ユーザー名ごとに返す。ボタンがない行は null。
function readRowButtons() {
  return Object.fromEntries(
    readRows().map((name) => [name, findRowButton(name!)?.textContent ?? null]),
  );
}

function findButton(text: string) {
  return [...container.querySelectorAll("main button")].find((button) => button.textContent === text);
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
    // サーバーは、大文字のIDでも同じ人として答え、応答のIDは小文字で返す。
    const data = await intercept(request, () => respond(config.method ?? "get", url.toLowerCase(), config.params));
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

  it("shows the next screen from the top when the menu is pressed, and still restores the list", async () => {
    await openListOf40From45();
    window.scrollTo(0, 1234);
    intercept = async (request, apply) => (request === "get /posts/timeline" ? { posts: [] } : apply());

    await click(container.querySelector('.left-sidebar__item[aria-label="ホーム"]'));

    expect(currentPath()).toBe("/");
    expect(window.scrollY).toBe(0);
    await goBack();
    expect(readRows()).toEqual(numberedNames(45, 6));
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

describe("following and unfollowing inside a list", () => {
  it("shows each row's button by my own follows, not the list owner's", async () => {
    follow("b", "a");
    follow("c", "a");
    follow("a", "c");
    follow("me", "b");

    await openPage("/users/user-a/followers");

    expect(readRowButtons()).toEqual({ b: "フォロー中", c: "フォローする" });
  });

  it("changes the button after following, and the following list and count include the person", async () => {
    follow("d", "me");
    await openPage("/?tab=profile");
    expect(readCount("フォロー")).toBe("0");
    await click(findLink("フォロワー"));

    await click(findRowButton("d"));

    expect(readRowButtons()).toEqual({ d: "フォロー中" });
    await goBack();
    expect(readCount("フォロー")).toBe("1");
    await click(findLink("フォロー"));
    expect(readRowButtons()).toEqual({ d: "フォロー中" });
  });

  async function unfollowFromRow(name: string) {
    await click(findRowButton(name));
    await click(findButton("解除"));
  }

  it("keeps an unfollowed person in another person's list, also after reopening it, with the same counts", async () => {
    follow("b", "a");
    follow("me", "b");
    await openPage("/users/user-a");
    await click(findLink("フォロワー"));

    await unfollowFromRow("b");

    expect(readRowButtons()).toEqual({ b: "フォローする" });
    await goBack();
    expect(readCount("フォロワー")).toBe("1");
    expect(readCount("フォロー")).toBe("0");
    await click(findLink("フォロワー"));
    expect(readRowButtons()).toEqual({ b: "フォローする" });
  });

  function followThree() {
    follow("me", "d");
    follow("me", "c");
    follow("me", "b");
  }

  it("leaves the unfollowed row where it is in my following list", async () => {
    followThree();
    await openPage("/users/user-me/following");

    await unfollowFromRow("c");

    expect(readRows()).toEqual(["b", "c", "d"]);
    expect(readRowButtons()).toEqual({ b: "フォロー中", c: "フォローする", d: "フォロー中" });
  });

  it("counts one less and drops the unfollowed person when my following list is opened again", async () => {
    followThree();
    await openPage("/?tab=profile");
    await click(findLink("フォロー"));
    await unfollowFromRow("c");

    await goBack();
    expect(readCount("フォロー")).toBe("2");
    await click(findLink("フォロー"));

    expect(readRows()).toEqual(["b", "d"]);
  });

  it("offers no follow button on my own row", async () => {
    follow("me", "a");

    await openPage("/users/user-a/followers");

    expect(readRowButtons()).toEqual({ me: null });
  });

  // 指定した要求は、answer か fail を呼ぶまで応答を返さない。
  function holdFollowRequest(heldRequest: string) {
    const held = { answer: () => {}, fail: () => {} };
    intercept = (request, apply) =>
      request === heldRequest
        ? new Promise((resolve, reject) => {
            held.answer = () => resolve(apply());
            held.fail = () => reject(httpError(500));
          })
        : Promise.resolve(apply());
    return held;
  }

  it("follows once when the button is pressed twice before the response", async () => {
    follow("d", "me");
    await openPage("/users/user-me/followers");
    const held = holdFollowRequest("post /users/user-d/follow");
    requests = [];

    await click(findRowButton("d"));
    await click(findRowButton("d"));
    await act(async () => held.answer());

    expect(requests).toEqual(["post /users/user-d/follow"]);
    expect(readRowButtons()).toEqual({ d: "フォロー中" });
    await moveTo("/?tab=profile");
    expect(readCount("フォロー")).toBe("1");
  });

  it("changes only the row that succeeded when another row's request fails later", async () => {
    follow("c", "me");
    follow("b", "me");
    await openPage("/users/user-me/followers");
    const heldForB = holdFollowRequest("post /users/user-b/follow");

    await click(findRowButton("b"));
    await click(findRowButton("c"));
    await act(async () => heldForB.fail());

    expect(readRowButtons()).toEqual({ b: "フォローする", c: "フォロー中" });
    expect(findRow("b")?.textContent).toContain("フォローの更新に失敗しました");
    expect(findRow("c")?.textContent).not.toContain("フォローの更新に失敗しました");
  });

  it("keeps the button and the count when unfollowing fails, and can be pressed again", async () => {
    follow("me", "b");
    await openPage("/users/user-me/following");
    intercept = async (request, apply) => {
      if (request.startsWith("delete ")) throw httpError(500);
      return apply();
    };

    await unfollowFromRow("b");

    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("フォローの更新に失敗しました");
    await click(findButton("キャンセル"));
    expect(readRowButtons()).toEqual({ b: "フォロー中" });
    await moveTo("/?tab=profile");
    expect(readCount("フォロー")).toBe("1");

    intercept = async (_request, apply) => apply();
    await goBack();
    await unfollowFromRow("b");
    expect(readRowButtons()).toEqual({ b: "フォローする" });
  });

  it("follows again from the row that was left, at the same position", async () => {
    followThree();
    await openPage("/?tab=profile");
    await click(findLink("フォロー"));
    await unfollowFromRow("c");

    await click(findRowButton("c"));

    expect(readRows()).toEqual(["b", "c", "d"]);
    expect(readRowButtons()).toEqual({ b: "フォロー中", c: "フォロー中", d: "フォロー中" });
    await goBack();
    expect(readCount("フォロー")).toBe("3");
  });

  it("sends nothing and changes nothing when the unfollow is cancelled", async () => {
    followThree();
    await openPage("/users/user-me/following");
    requests = [];

    await click(findRowButton("c"));
    await click(findButton("キャンセル"));

    expect(requests).toEqual([]);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(readRows()).toEqual(["b", "c", "d"]);
    expect(findRowButton("c")?.textContent).toBe("フォロー中");
  });

  it("shows the new state on the row after following from the profile and going back", async () => {
    follow("b", "a");
    await openPage("/users/user-a/followers");
    await click(findLink("@b"));
    await click(findButton("フォローする"));

    await goBack();

    expect(readRowButtons()).toEqual({ b: "フォロー中" });
  });

  it.each([
    ["a row", "/users/user-a/followers", () => findRowButton("b")],
    ["the profile", "/users/user-b", () => findButton("フォローする")],
  ])("does not apply a late result from %s to the lists of the next signed-in user", async (_from, path, find) => {
    follow("b", "a");
    await openPage(path);
    // 前の利用者の要求なので、次の利用者のフォローは増えない。
    let answer = () => {};
    intercept = (request, apply) =>
      request.startsWith("post ")
        ? new Promise((resolve) => {
            answer = () => resolve({});
          })
        : Promise.resolve(apply());
    await click(find());
    await act(async () => clearFollowLists());
    await moveTo("/users/user-a/followers");

    await act(async () => answer());

    expect(readRowButtons()).toEqual({ b: "フォローする" });
  });
});

describe("a profile opened with an upper case id", () => {
  async function openListAndUpperCaseProfile() {
    follow("b", "a");
    await openPage("/users/user-a/followers");
    await moveTo("/users/USER-B");
  }

  it("shows the follow on the row of the remembered list", async () => {
    await openListAndUpperCaseProfile();

    await click(findButton("フォローする"));
    expect(findButton("フォロー中")).toBeDefined();
    await goBack();

    expect(readRowButtons()).toEqual({ b: "フォロー中" });
  });

  it("keeps the row's button disabled while the request from the profile is running", async () => {
    await openListAndUpperCaseProfile();
    intercept = (request, apply) =>
      request.startsWith("post ") ? new Promise(() => {}) : Promise.resolve(apply());

    await click(findButton("フォローする"));
    await goBack();

    expect(findRowButton("b")?.disabled).toBe(true);
  });
});

describe("while a follow request is still running", () => {
  // POST は answer か fail を呼ぶまで返さない。appliedAtOnce なら、サーバーへの反映は応答より先に終わる。
  function holdPost(appliedAtOnce = false) {
    const held = { answer: () => {}, fail: () => {} };
    intercept = (request, apply) => {
      if (!request.startsWith("post ")) return Promise.resolve(apply());
      const applied = appliedAtOnce ? apply() : undefined;
      return new Promise((resolve, reject) => {
        held.answer = () => resolve(appliedAtOnce ? applied : apply());
        held.fail = () => reject(httpError(500));
      });
    };
    return held;
  }

  function findProfileButton() {
    return container.querySelector<HTMLButtonElement>("main button");
  }

  async function pressFollowOnRowAndOpenProfile() {
    follow("b", "me");
    await openPage("/users/user-me/followers");
    await click(findRowButton("b"));
    await click(findLink("@b"));
  }

  it("cannot be pressed again on the profile or on the row until the response arrives", async () => {
    holdPost();
    await pressFollowOnRowAndOpenProfile();

    expect(findProfileButton()?.disabled).toBe(true);
    await goBack();
    expect(findRowButton("b")?.disabled).toBe(true);
  });

  it("can be pressed again on the profile after the request fails", async () => {
    const held = holdPost();
    await pressFollowOnRowAndOpenProfile();

    await act(async () => held.fail());

    expect(findProfileButton()?.textContent).toBe("フォローする");
    expect(findProfileButton()?.disabled).toBe(false);
    expect(readCount("フォロワー")).toBe("0");
  });

  it("does not keep the next signed-in user's button disabled", async () => {
    follow("b", "me");
    holdPost();
    await openPage("/users/user-me/followers");
    await click(findRowButton("b"));

    await act(async () => clearFollowLists());

    expect(findRowButton("b")?.disabled).toBe(false);
  });

  // request に当たる要求のうち最初の1件は、その場で応答を作り、answer を呼ぶまで返さない。
  function holdFirstAnswer(request: string, next = intercept) {
    const held = { answer: () => {} };
    let isHeld = false;
    intercept = (sent, apply) => {
      if (sent !== request || isHeld) return next(sent, apply);
      isHeld = true;
      const data = apply();
      return new Promise((resolve) => {
        held.answer = () => resolve(data);
      });
    };
    return held;
  }

  it.each([
    ["before", false],
    ["after", true],
  ])("shows the followed state and counts once when the profile was read %s the follow was applied", async (_when, appliedAtOnce) => {
    const held = holdPost(appliedAtOnce);
    await pressFollowOnRowAndOpenProfile();

    await act(async () => held.answer());

    expect(findProfileButton()?.textContent).toBe("フォロー中");
    expect(findProfileButton()?.disabled).toBe(false);
    expect(readCount("フォロワー")).toBe("1");
  });

  it("shows the followed state at once, before the profile is read again", async () => {
    const held = holdPost();
    await pressFollowOnRowAndOpenProfile();
    holdFirstAnswer("get /users/user-b");

    await act(async () => held.answer());

    expect(findProfileButton()?.textContent).toBe("フォロー中");
    expect(container.textContent).toContain("bio of b");
  });

  it("ignores a profile read that arrives after the newer one", async () => {
    follow("b", "me");
    const held = holdPost();
    await openPage("/users/user-me/followers");
    await click(findRowButton("b"));
    const firstRead = holdFirstAnswer("get /users/user-b");
    await click(findLink("@b"));

    await act(async () => held.answer());
    await act(async () => firstRead.answer());

    expect(findProfileButton()?.textContent).toBe("フォロー中");
    expect(readCount("フォロワー")).toBe("1");
  });

  it("keeps the profile on screen when reading it again fails", async () => {
    const held = holdPost();
    await pressFollowOnRowAndOpenProfile();
    const postOnly = intercept;
    intercept = (request, apply) =>
      request === "get /users/user-b" ? Promise.reject(httpError(500)) : postOnly(request, apply);

    await act(async () => held.answer());

    expect(container.textContent).toContain("bio of b");
    expect(findProfileButton()?.textContent).toBe("フォロー中");
  });

  it.each([
    ["in order", false],
    ["with the first read arriving last", true],
  ])("counts the follow on my own profile opened meanwhile (%s)", async (_order, firstReadArrivesLast) => {
    follow("b", "me");
    const held = holdPost();
    await openPage("/users/user-me/followers");
    await click(findRowButton("b"));
    const firstRead = firstReadArrivesLast ? holdFirstAnswer("get /users/me") : undefined;
    await moveTo("/?tab=profile");

    await act(async () => held.answer());
    await act(async () => firstRead?.answer());

    expect(readCount("フォロー")).toBe("1");
  });

  it("keeps the question count I am choosing when my profile is read again", async () => {
    follow("b", "me");
    const held = holdPost();
    await openPage("/users/user-me/followers");
    await click(findRowButton("b"));
    await moveTo("/?tab=profile");
    const select = container.querySelector("select")!;
    await act(async () => {
      select.value = "7";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

    await act(async () => held.answer());

    expect(container.querySelector("select")?.value).toBe("7");
    expect(readCount("フォロー")).toBe("1");
  });

  it("does not change the profile shown to the next signed-in user", async () => {
    // 前の利用者の要求なので、次の利用者が読み直したプロフィールには入っていない。
    const held = holdPost();
    await openPage("/users/user-b");
    await click(findProfileButton());

    await act(async () => clearFollowLists());
    await act(async () => held.answer());

    expect(findProfileButton()?.textContent).toBe("フォローする");
    expect(readCount("フォロワー")).toBe("0");
  });

  it("returns the focus to the row's button after unfollowing", async () => {
    follow("me", "b");
    await openPage("/users/user-me/following");
    const rowButton = findRowButton("b") as HTMLButtonElement;
    rowButton.focus();

    await click(rowButton);
    await click(findButton("解除"));

    expect(document.activeElement).toBe(rowButton);
  });

  it("shows the followed state on a first page asked for before the follow succeeded", async () => {
    follow("b", "me");
    follow("b", "a");
    const held = holdPost();
    await openPage("/users/user-me/followers");
    await click(findRowButton("b"));
    const staleList = holdFirstAnswer("get /users/user-a/followers");
    await moveTo("/users/user-a/followers");

    await act(async () => held.answer());
    await act(async () => staleList.answer());

    expect(readRowButtons()).toEqual({ b: "フォロー中" });
  });

  it("shows the followed state on a next page asked for before the follow succeeded", async () => {
    followNumbered("a", 21);
    const held = holdPost();
    await openPage("/users/user-p01");
    await click(findProfileButton());
    await moveTo("/users/user-a/following");
    const stalePage = holdFirstAnswer("get /users/user-a/following");
    await click(findMoreButton());

    await act(async () => held.answer());
    await act(async () => stalePage.answer());

    expect(findRowButton("p01")?.textContent).toBe("フォロー中");
  });

  it("shows what the server says on a list asked for after the follow succeeded", async () => {
    follow("b", "me");
    follow("b", "a");
    await openPage("/users/user-me/followers");
    await click(findRowButton("b"));
    unfollow("me", "b");

    await moveTo("/users/user-a/followers");

    expect(readRowButtons()).toEqual({ b: "フォローする" });
  });
});

// request に当たる次の1件を、answer を呼ぶまで返さない。
function holdNext(request: string) {
  const held = { answer: () => {} };
  const next = intercept;
  let isHeld = false;
  intercept = (sent, apply) => {
    if (sent !== request || isHeld) return next(sent, apply);
    isHeld = true;
    const data = apply();
    return new Promise((resolve) => {
      held.answer = () => resolve(data);
    });
  };
  return held;
}

function failWith(status: number, prefix: string) {
  const next = intercept;
  intercept = async (request, apply) => {
    if (request.startsWith(prefix)) throw httpError(status);
    return next(request, apply);
  };
}

function mainText() {
  return container.querySelector("main")?.textContent ?? "";
}

describe("unfollow confirmation", () => {
  it.each(["Enter", " "])("leaves the key %j to the focused button", async (key) => {
    follow("me", "b");
    await openPage("/users/user-b");
    await click(findButton("フォロー中"));
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    await act(async () => void findButton("解除")!.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(false);
  });
});

describe("my profile", () => {
  it("shows the saved question count", async () => {
    intercept = async (_request, apply) => ({ ...(apply() as object), default_question_count: 7 });
    await openPage("/?tab=profile");
    expect(container.querySelector("select")?.value).toBe("7");
  });
  it("shows a failure when the first load fails", async () => {
    failWith(500, "get /users/me");
    await openPage("/?tab=profile");
    expect(mainText()).toContain("プロフィールの取得に失敗しました");
  });
  it("stays on screen when reading it again fails", async () => {
    follow("b", "me");
    await openPage("/users/user-me/followers");
    const held = holdNext("post /users/user-b/follow");
    await click(findRowButton("b"));
    await moveTo("/?tab=profile");
    failWith(500, "get /users/me");
    await act(async () => held.answer());
    expect(mainText()).toContain("bio of me");
  });
});

describe("another person's profile", () => {
  it.each([
    [400, "見つかりません"],
    [500, "プロフィールの取得に失敗しました"],
  ])("answers a %i with its own message", async (status, message) => {
    failWith(status, "get /users/user-b");
    await openPage("/users/user-b");
    expect(mainText()).toBe(message);
  });
  it("shows only the spinner while loading", async () => {
    intercept = () => new Promise(() => {});
    await openPage("/users/user-b");
    expect(mainText()).toBe("");
  });
  it("changes the count by one even when reading it again fails", async () => {
    follow("x", "b");
    await openPage("/users/user-b");
    failWith(500, "get /users/user-b");
    await click(findButton("フォローする"));
    expect(readCount("フォロワー")).toBe("2");
    await click(findButton("フォロー中"));
    await click(findButton("解除"));
    expect(readCount("フォロワー")).toBe("1");
  });
  it("uses the display name for the avatar and shows no error", async () => {
    displayNames.b = "Zoe";
    await openPage("/users/user-b");
    // 先頭の Z は、画像がないときのアイコンの頭文字。
    expect(mainText()).toContain("ZZoe");
    expect(container.querySelector('main [role="alert"]')).toBeNull();
  });
});

describe("lists", () => {
  it.each([
    ["following", "フォロー中"],
    ["followers", "フォロワー"],
  ])("titles the %s list", async (kind, title) => {
    await openPage(`/users/user-a/${kind}`);
    expect(container.querySelector("main h2")?.textContent).toBe(title);
  });
  it("says a malformed user is not found, as an alert and without rows", async () => {
    failWith(400, "get /users/user-a/followers");
    await openPage("/users/user-a/followers");
    expect(container.querySelector('main [role="alert"]')?.textContent).toBe("見つかりません");
    expect(readRows()).toEqual([]);
  });
  it("shows no error on a list opened again", async () => {
    follow("b", "a");
    await openPage("/users/user-a");
    await click(findLink("フォロワー"));
    await goBack();
    await moveInHistory(1);
    expect(readRows()).toEqual(["b"]);
    expect(container.querySelector('main [role="alert"]')).toBeNull();
  });
  it("shows nobody twice when an answer arrives after leaving and reading more again", async () => {
    for (const name of numberedNames(25, 1).reverse()) follow(name, "a");
    await openPage("/users/user-a");
    await click(findLink("フォロワー"));
    const held = holdNext("get /users/user-a/followers");
    await click(findMoreButton());
    await goBack();
    await moveInHistory(1);
    await click(findMoreButton());
    await act(async () => held.answer());
    expect(readRows()).toEqual(numberedNames(25, 1));
  });
  it("keeps the browser's position on the screen it goes back to", async () => {
    await openPage("/users/user-a");
    await click(findLink("フォロワー"));
    await moveInHistory(-1, 300);
    expect(window.scrollY).toBe(300);
  });
  it("keeps one row waiting when another row's request finishes first", async () => {
    follow("b", "a");
    follow("c", "a");
    await openPage("/users/user-a/followers");
    holdNext("post /users/user-b/follow");
    await click(findRowButton("b"));
    await click(findRowButton("c"));
    expect(findRowButton("c")?.disabled).toBe(false);
    expect(findRowButton("b")?.disabled).toBe(true);
  });
});

it("selects the menu only on the main screen", () => {
  expect(currentTab("/", "")).toBe("timeline");
  expect(currentTab("/", "?tab=profile")).toBe("profile");
  expect(currentTab("/users/user-a", "?tab=profile")).toBeNull();
});

it("shows the description of an empty state", async () => {
  root = createRoot(container);
  await act(async () => root.render(<EmptyState title="t" description="説明" />));
  expect(container.textContent).toContain("説明");
});
