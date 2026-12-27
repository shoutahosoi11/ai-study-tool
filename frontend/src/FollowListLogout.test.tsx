// @vitest-environment jsdom
import axios, { type AxiosAdapter } from "axios";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import { apiClient } from "./api/client";

// firebase だけを偽物にして、本物のログアウトとログインの処理を通す。
const firebase = vi.hoisted(() => {
  type FakeUser = { uid: string; getIdToken: () => Promise<string> };
  const auth = { currentUser: null as FakeUser | null };
  const listeners = new Set<(user: FakeUser | null) => void>();
  return {
    auth,
    listeners,
    changeUser(uid: string | null) {
      auth.currentUser = uid ? { uid, getIdToken: async () => uid } : null;
      listeners.forEach((listener) => listener(auth.currentUser));
    },
  };
});
vi.mock("firebase/app", () => ({ initializeApp: vi.fn(), getApps: () => [{}] }));
vi.mock("firebase/auth", () => ({
  getAuth: () => firebase.auth,
  onAuthStateChanged: (_auth: unknown, listener: (user: unknown) => void) => {
    firebase.listeners.add(listener);
    void Promise.resolve().then(() => listener(firebase.auth.currentUser));
    return () => firebase.listeners.delete(listener);
  },
  signOut: async () => firebase.changeUser(null),
  signInWithEmailAndPassword: async () => firebase.changeUser("bob"),
}));
vi.mock("./components/system/KindleSyncBootstrap", () => ({
  KindleSyncBootstrap: () => null,
}));

function respond(url: string, params?: { cursor?: string }) {
  const viewer = firebase.auth.currentUser?.uid ?? "";
  if (url === "/posts/timeline") return { posts: [], limit: 20, offset: 0 };
  if (url.endsWith("/following")) {
    const name = params?.cursor ? `next_row_for_${viewer}` : `row_for_${viewer}`;
    return {
      users: [{ id: name, username: name, display_name: name, is_following: true, is_me: false }],
      ...(params?.cursor ? {} : { next_cursor: "cursor" }),
    };
  }
  return {
    id: viewer,
    username: viewer,
    display_name: viewer,
    following_count: 1,
    follower_count: 0,
    // alice だけが、開いているプロフィールの人をフォローしている。
    is_following: viewer === "alice",
  };
}

// 要求したときの利用者への応答を作ってから、テストが止めている間は返さずに待つ。
let holdResponse: (url: string) => Promise<void>;
const adapter: AxiosAdapter = async (config) => {
  const url = config.url ?? "";
  const data = respond(url, config.params);
  await holdResponse(url);
  return { data, status: 200, statusText: "OK", headers: {}, config };
};
const originalAdapters = [axios.defaults.adapter, apiClient.defaults.adapter];

let container: HTMLDivElement;
let root: Root;

async function openPage(path: string) {
  window.history.replaceState(null, "", path);
  root = createRoot(container);
  await act(async () => root.render(<App />));
}

function readRows() {
  return [...container.querySelectorAll("main li")].map((row) => row.querySelector("a")?.textContent?.split("@")[1]);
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

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("scrollTo", vi.fn());
  holdResponse = async () => {};
  axios.defaults.adapter = adapter;
  apiClient.defaults.adapter = adapter;
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  [axios.defaults.adapter, apiClient.defaults.adapter] = originalAdapters;
  vi.unstubAllGlobals();
});

it("does not show rows loaded by the previous user after another user signs in", async () => {
  firebase.changeUser("alice");
  await openPage("/?tab=profile");
  await click(findByText("main a", "フォロー"));
  expect(container.textContent).toContain("@row_for_alice");

  await click(container.querySelector('aside button[aria-label="プロフィール"]'));
  await click(findByText("button", "ログアウト"));
  expect(window.location.pathname).toBe("/login");
  await click(container.querySelector('button[type="submit"]'));
  expect(window.location.pathname).toBe("/");
  while (!window.location.pathname.endsWith("/following")) await goBack();

  expect(container.textContent).toContain("@row_for_bob");
  expect(container.textContent).not.toContain("@row_for_alice");
});

it("reads the open list again when the user changes without a logout", async () => {
  firebase.changeUser("alice");
  await openPage("/users/user-a/following");
  expect(readRows()).toEqual(["row_for_alice"]);

  await act(async () => firebase.changeUser("bob"));

  expect(readRows()).toEqual(["row_for_bob"]);
  expect(container.textContent).not.toContain("まだいません");
});

it("drops the next page of the previous user when the user changes while it is loading", async () => {
  firebase.changeUser("alice");
  await openPage("/users/user-a/following");
  let answerAlice = () => {};
  holdResponse = () =>
    new Promise((resolve) => {
      answerAlice = resolve;
    });
  await click(findByText("main button", "More"));
  holdResponse = async () => {};

  await act(async () => firebase.changeUser("bob"));
  await act(async () => answerAlice());

  expect(readRows()).toEqual(["row_for_bob"]);
  await click(findByText("main button", "More"));
  expect(readRows()).toEqual(["row_for_bob", "next_row_for_bob"]);
});

it("reads the open profile again when the user changes without a logout", async () => {
  firebase.changeUser("alice");
  await openPage("/users/user-a");
  expect(findByText("main button", "フォロー")?.textContent).toBe("フォロー中");

  await act(async () => firebase.changeUser("bob"));

  expect(findByText("main button", "フォロー")?.textContent).toBe("フォローする");
});
