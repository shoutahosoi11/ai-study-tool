// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import { apiClient } from "./api/client";

// ログインの状態だけを偽物にして、本物の ProtectedRoute と KindleSyncBootstrap を通す。
// 登録と同時に今の利用者を知らせる。遅らせると、ログイン前の同期の処理が act の中で終わらない。
const signIn = vi.hoisted(() => {
  type Listener = (user: { uid: string } | null) => void;
  const listeners = new Set<Listener>();
  let user: { uid: string } | null = null;
  return {
    changeUser(uid: string | null) {
      user = uid ? { uid } : null;
      [...listeners].forEach((listener) => listener(user));
    },
    listen(listener: Listener) {
      listeners.add(listener);
      listener(user);
      return () => listeners.delete(listener);
    },
  };
});
vi.mock("./api/auth", () => ({
  onAuthChanged: signIn.listen,
  getIdToken: vi.fn(async () => null),
  getStoredCSRFToken: vi.fn(() => ""),
  createWebSession: vi.fn(),
  signOutUser: async () => signIn.changeUser(null),
  signInWithEmail: async () => signIn.changeUser("bob"),
  getReauthMethod: vi.fn(() => null),
  reauthenticateForSensitiveAction: vi.fn(),
}));

const postByCarol = {
  id: "post-of-carol",
  user_id: "user-carol",
  username: "carol",
  display_name: "Carol",
  body: "carol studied",
  type: "text",
  question_count: 0,
  repost_count: 0,
  like_count: 0,
  comment_count: 0,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  score: 0,
};

function profileOf(name: string) {
  return {
    id: `user-${name}`,
    username: name,
    display_name: name.toUpperCase(),
    plan: "free",
    default_question_count: 3,
    following_count: 1,
    follower_count: 0,
    is_following: false,
    is_me: name === "me",
  };
}

function respond(url: string): unknown {
  if (url === "/posts/timeline") return { posts: [postByCarol], limit: 20, offset: 0 };
  if (url === "/questions/sync") return { books: [], queued_count: 0, skipped_due_to_daily_limit: false };
  if (url === "/users/user-carol/following") {
    return { users: [{ id: "user-dave", username: "dave", display_name: "Dave", is_following: false, is_me: false }] };
  }
  if (url === "/users/me") return profileOf("me");
  if (url === "/users/user-carol") return profileOf("carol");
  return {};
}

const originalAdapter = apiClient.defaults.adapter;
let requests: string[];
let container: HTMLDivElement;
let root: Root;

async function openPage(path: string) {
  window.history.replaceState(null, "", path);
  root = createRoot(container);
  await act(async () => root.render(<App />));
}

async function click(element: Element | null | undefined) {
  if (!element) throw new Error("element to click is missing");
  await act(async () => (element as HTMLElement).click());
}

function findByText(selector: string, text: string) {
  return [...container.querySelectorAll(selector)].find((element) => element.textContent?.includes(text));
}

async function goBack() {
  await act(async () => {
    const moved = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
    window.history.back();
    await moved;
  });
}

function countQuestionSyncs() {
  return requests.filter((request) => request === "post /questions/sync").length;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("scrollTo", vi.fn());
  requests = [];
  apiClient.defaults.adapter = async (config) => {
    const url = config.url ?? "";
    requests.push(`${config.method} ${url}`);
    return { data: respond(url), status: 200, statusText: "OK", headers: {}, config };
  };
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  apiClient.defaults.adapter = originalAdapter;
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

it("does not sync questions again while moving between home, a profile and a list", async () => {
  signIn.changeUser("alice");
  await openPage("/");
  expect(countQuestionSyncs()).toBe(1);

  await click(findByText("main a", "Carol"));
  expect(container.textContent).toContain("@carol");
  expect(countQuestionSyncs()).toBe(1);

  await click(findByText("main a", "フォロー"));
  expect(container.textContent).toContain("@dave");
  expect(countQuestionSyncs()).toBe(1);

  await goBack();
  expect(window.location.pathname).toBe("/users/user-carol");
  expect(countQuestionSyncs()).toBe(1);

  await click(container.querySelector('aside button[aria-label="ホーム"]'));
  expect(window.location.pathname).toBe("/");
  expect(container.textContent).toContain("carol studied");
  expect(countQuestionSyncs()).toBe(1);
});

it("syncs questions again when another user signs in after a logout", async () => {
  signIn.changeUser("alice");
  await openPage("/?tab=profile");
  expect(countQuestionSyncs()).toBe(1);

  await click(findByText("main button", "ログアウト"));
  expect(window.location.pathname).toBe("/login");
  await click(container.querySelector('button[type="submit"]'));

  expect(window.location.pathname).toBe("/");
  expect(countQuestionSyncs()).toBe(2);
});

it("shows the onboarding guide only on home", async () => {
  signIn.changeUser("alice");
  await openPage("/");
  expect(container.textContent).toContain("学習を始める");

  await click(findByText("main a", "Carol"));
  expect(container.textContent).not.toContain("学習を始める");

  await click(findByText("main a", "フォロー"));
  expect(container.textContent).not.toContain("学習を始める");
});

it.each(["/", "/users/user-carol", "/users/user-carol/following", "/users/user-carol/followers"])(
  "sends a signed-out visitor of %s to login",
  async (path) => {
    signIn.changeUser(null);

    await openPage(path);

    expect(window.location.pathname).toBe("/login");
    expect(countQuestionSyncs()).toBe(0);
  },
);
