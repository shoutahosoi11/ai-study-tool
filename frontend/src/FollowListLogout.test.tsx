// @vitest-environment jsdom
import axios, { type AxiosAdapter } from "axios";
import { act } from "react";
import { createRoot } from "react-dom/client";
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

function respond(url: string) {
  const viewer = firebase.auth.currentUser?.uid ?? "";
  if (url === "/posts/timeline") return { posts: [], limit: 20, offset: 0 };
  if (url.endsWith("/following")) {
    const name = `row_for_${viewer}`;
    return { users: [{ id: name, username: name, display_name: name, is_following: true, is_me: false }] };
  }
  return { id: viewer, username: viewer, display_name: viewer, following_count: 1, follower_count: 0 };
}

const adapter: AxiosAdapter = async (config) => ({
  data: respond(config.url ?? ""),
  status: 200,
  statusText: "OK",
  headers: {},
  config,
});
const originalAdapters = [axios.defaults.adapter, apiClient.defaults.adapter];

let container: HTMLDivElement;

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
  axios.defaults.adapter = adapter;
  apiClient.defaults.adapter = adapter;
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  container.remove();
  [axios.defaults.adapter, apiClient.defaults.adapter] = originalAdapters;
  vi.unstubAllGlobals();
});

it("does not show rows loaded by the previous user after another user signs in", async () => {
  firebase.changeUser("alice");
  window.history.replaceState(null, "", "/?tab=profile");
  const root = createRoot(container);
  await act(async () => root.render(<App />));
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
  act(() => root.unmount());
});
