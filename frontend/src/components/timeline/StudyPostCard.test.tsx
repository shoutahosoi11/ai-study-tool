import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { AxiosError } from "axios";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../../api/client";
import type { PostComment, TimelinePost } from "../../types/post";
import { StudyPostCard } from "./StudyPostCard";

// Firebase is outside the screen; the API itself is replaced by the adapter below.
vi.mock("../../api/auth", () => ({
  getIdToken: async () => "",
  getStoredCSRFToken: () => "",
  createWebSession: async () => false,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const post: TimelinePost = {
  id: "post-1",
  user_id: "author",
  body: "post body",
  type: "study",
  question_count: 0,
  repost_count: 0,
  like_count: 0,
  comment_count: 2,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  score: 0,
  username: "author",
  display_name: "Author",
};

function commentBy(id: string, userId: string, content: string): PostComment {
  return {
    id,
    post_id: post.id,
    user_id: userId,
    username: userId,
    display_name: userId,
    content,
    created_at: "2026-12-02T00:00:00Z",
  };
}

const DELETE_ERROR = "コメントの削除に失敗しました。時間をおいてお試しください";

type Reply = { status: number; data: unknown };

let container: HTMLDivElement;
let root: Root;
// Replies to GET /users/me, in order. Success once these run out.
let getMeReplies: Reply[];
let deleteRequests: string[];
// Replies to DELETE requests, in order. Success once these run out.
let deleteReplies: (Reply | "network-error")[];
let deleteGate: Promise<void> | undefined;
let listedComments: PostComment[];

function respond(config: InternalAxiosRequestConfig, { status, data }: Reply): AxiosResponse {
  const response = { status, data, statusText: "", headers: {}, config };
  if (status >= 400) {
    throw new AxiosError("request failed", "ERR_BAD_REQUEST", config, {}, response);
  }
  return response;
}

beforeEach(() => {
  getMeReplies = [];
  deleteRequests = [];
  deleteReplies = [];
  deleteGate = undefined;
  listedComments = [commentBy("mine", "me", "my comment"), commentBy("theirs", "other", "their comment")];
  apiClient.defaults.adapter = async (config) => {
    const request = `${config.method} ${config.url}`;
    if (request === "get /users/me") {
      return respond(config, getMeReplies.shift() ?? { status: 200, data: { id: "me" } });
    }
    if (request === "get /posts/post-1/comments") {
      return respond(config, { status: 200, data: { comments: listedComments, limit: 20, offset: 0 } });
    }
    if (config.method === "delete") {
      deleteRequests.push(config.url ?? "");
      await deleteGate;
      const reply = deleteReplies.shift() ?? { status: 200, data: { status: "deleted" } };
      if (reply === "network-error") {
        throw new AxiosError("Network Error", "ERR_NETWORK", config);
      }
      return respond(config, reply);
    }
    throw new Error(`unexpected request: ${request}`);
  };
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function click(element: Element) {
  await act(async () => {
    (element as HTMLElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function findButton(scope: Element, name: string): HTMLButtonElement | undefined {
  return Array.from(scope.querySelectorAll("button")).find(
    (button) => (button.getAttribute("aria-label") ?? button.textContent) === name
  );
}

function getButton(scope: Element, name: string): HTMLButtonElement {
  const button = findButton(scope, name);
  if (!button) {
    throw new Error(`button not found: ${name}`);
  }
  return button;
}

function commentBox(content: string): Element | undefined {
  return Array.from(container.querySelectorAll("p")).find((p) => p.textContent === content)?.parentElement ?? undefined;
}

function getDialog() {
  return container.querySelector('[role="dialog"]');
}

// jsdom does not move focus on Tab, so only the dialog's own key handling can.
async function pressTab(shiftKey = false) {
  await act(async () => {
    const event = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
    document.activeElement!.dispatchEvent(event);
  });
}

function findInertElement() {
  return container.querySelector("[inert]");
}

function holdDeleteReplies() {
  let open = () => {};
  deleteGate = new Promise<void>((resolve) => {
    open = resolve;
  });
  return () =>
    act(async () => {
      open();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

async function openDetail(shownPost = post) {
  await act(async () => root.render(<StudyPostCard post={shownPost} />));
  await click(getButton(container, "Author の投稿詳細を開く"));
}

async function confirmDelete() {
  await click(getButton(commentBox("my comment")!, "削除"));
  await click(getButton(getDialog()!, "削除"));
}

function expectDeletedScreen() {
  expect(getDialog()).toBeNull();
  expect(commentBox("my comment")).toBeUndefined();
  expect(commentBox("their comment")).toBeDefined();
  expect(findButton(container, "コメント 1")).toBeDefined();
  expect(findButton(container, "コメント 2")).toBeUndefined();
  expect(container.textContent).not.toContain(DELETE_ERROR);
}

describe("StudyPostCard comment deletion", () => {
  it("W1: shows the delete button only on my own comment", async () => {
    await openDetail();

    expect(findButton(commentBox("my comment")!, "削除")).toBeDefined();
    expect(findButton(commentBox("their comment")!, "削除")).toBeUndefined();
  });

  it("W2: sends nothing when the confirmation is cancelled", async () => {
    await openDetail();
    await click(getButton(commentBox("my comment")!, "削除"));

    await click(getButton(getDialog()!, "キャンセル"));

    expect(getDialog()).toBeNull();
    expect(deleteRequests).toEqual([]);
    expect(commentBox("my comment")).toBeDefined();
    expect(commentBox("their comment")).toBeDefined();
    expect(findButton(container, "コメント 2")).toBeDefined();
  });

  it("W3: deletes the confirmed comment and lowers the count", async () => {
    await openDetail();

    await confirmDelete();

    expect(deleteRequests).toEqual(["/posts/post-1/comments/mine"]);
    expectDeletedScreen();
  });

  it("W4: treats an already deleted comment as deleted", async () => {
    deleteReplies = [{ status: 404, data: { message: "comment not found" } }];
    await openDetail();

    await confirmDelete();

    expectDeletedScreen();
  });

  it.each([
    ["404 post not found", { status: 404, data: { message: "post not found" } }],
    ["403", { status: 403, data: { message: "only your own comment can be deleted" } }],
    ["500", { status: 500, data: { message: "internal server error" } }],
    ["network error", "network-error" as const],
  ])("W5: shows the error inside the confirmation and keeps the list (%s)", async (_name, reply) => {
    deleteReplies = [reply];
    await openDetail();

    await confirmDelete();

    expect(getDialog()?.textContent).toContain(DELETE_ERROR);
    if (reply !== "network-error") {
      expect(container.textContent).not.toContain(reply.data.message);
    }
    expect(container.textContent).not.toContain("Network Error");
    expect(container.textContent).not.toContain("request failed");
    expect(commentBox("my comment")).toBeDefined();
    expect(commentBox("their comment")).toBeDefined();
    expect(findButton(container, "コメント 2")).toBeDefined();
  });

  it("W6: clears the error and deletes when tried again", async () => {
    deleteReplies = [{ status: 500, data: { message: "internal server error" } }];
    await openDetail();
    await confirmDelete();
    expect(getDialog()?.textContent).toContain(DELETE_ERROR);
    // Holds the second reply so the screen can be read while it is in flight.
    const releaseReply = holdDeleteReplies();

    await click(getButton(getDialog()!, "削除"));
    expect(container.textContent).not.toContain(DELETE_ERROR);
    await releaseReply();

    expectDeletedScreen();
  });

  it("W7: sends once while the reply is pending", async () => {
    await openDetail();
    await click(getButton(commentBox("my comment")!, "削除"));
    const releaseReply = holdDeleteReplies();
    const deleteButton = getButton(getDialog()!, "削除");

    await click(deleteButton);
    await click(deleteButton);
    await releaseReply();

    expect(deleteRequests).toEqual(["/posts/post-1/comments/mine"]);
    expectDeletedScreen();
  });

  it("W8: hides the delete button without an error when getMe fails, and asks again on reopen", async () => {
    getMeReplies = [{ status: 500, data: { message: "internal server error" } }];
    await openDetail();

    expect(commentBox("my comment")).toBeDefined();
    expect(commentBox("their comment")).toBeDefined();
    expect(findButton(container, "削除")).toBeUndefined();
    expect(container.textContent).not.toContain("失敗");
    expect(container.textContent).not.toContain("internal server error");

    await click(getButton(container, "閉じる"));
    await click(getButton(container, "Author の投稿詳細を開く"));

    expect(findButton(commentBox("my comment")!, "削除")).toBeDefined();
    expect(findButton(commentBox("their comment")!, "削除")).toBeUndefined();
  });

  it("W9: focuses cancel and makes the post detail inert while the confirmation is open", async () => {
    await openDetail();

    await click(getButton(commentBox("my comment")!, "削除"));

    expect(document.activeElement).toBe(getButton(getDialog()!, "キャンセル"));
    expect(findInertElement()?.textContent).toContain("投稿の詳細");
    expect(findInertElement()?.contains(getDialog())).toBe(false);
  });

  it("W10: keeps Tab and Shift+Tab inside the confirmation", async () => {
    await openDetail();
    await click(getButton(commentBox("my comment")!, "削除"));
    const cancelButton = getButton(getDialog()!, "キャンセル");
    const deleteButton = getButton(getDialog()!, "削除");

    await pressTab();
    expect(document.activeElement).toBe(deleteButton);
    await pressTab();
    expect(document.activeElement).toBe(cancelButton);
    await pressTab(true);
    expect(document.activeElement).toBe(deleteButton);
    await pressTab(true);
    expect(document.activeElement).toBe(cancelButton);
  });

  it("W11: keeps the first comment as the target while the confirmation is open", async () => {
    listedComments = [commentBy("mine", "me", "my comment"), commentBy("mine-2", "me", "my second comment")];
    await openDetail();
    await click(getButton(commentBox("my comment")!, "削除"));

    await click(getButton(commentBox("my second comment")!, "削除"));
    await click(getButton(getDialog()!, "削除"));

    expect(deleteRequests).toEqual(["/posts/post-1/comments/mine"]);
    expect(commentBox("my second comment")).toBeDefined();
  });

  it("W12: holds the focus on the confirmation while deleting", async () => {
    await openDetail();
    await click(getButton(commentBox("my comment")!, "削除"));
    const releaseReply = holdDeleteReplies();
    await pressTab();

    await click(document.activeElement!);

    expect(document.activeElement).toBe(getDialog());
    await pressTab();
    expect(document.activeElement).toBe(getDialog());
    await pressTab(true);
    expect(document.activeElement).toBe(getDialog());
    await releaseReply();
  });

  it("W13: announces the error and returns the focus to delete", async () => {
    deleteReplies = [{ status: 500, data: { message: "internal server error" } }];
    await openDetail();

    await confirmDelete();

    expect(getDialog()?.querySelector('[role="alert"]')?.textContent).toBe(DELETE_ERROR);
    expect(document.activeElement).toBe(getButton(getDialog()!, "削除"));
  });

  it("W14: returns the focus to the button that opened the confirmation on cancel", async () => {
    await openDetail();
    const openerButton = getButton(commentBox("my comment")!, "削除");
    await click(openerButton);

    await click(getButton(getDialog()!, "キャンセル"));

    expect(findInertElement()).toBeNull();
    expect(document.activeElement).toBe(openerButton);
  });

  it("W15: moves the focus to the post detail after a delete", async () => {
    await openDetail();
    await click(getButton(commentBox("my comment")!, "削除"));
    const postDetail = findInertElement();

    await click(getButton(getDialog()!, "削除"));

    expect(postDetail).not.toBeNull();
    expect(findInertElement()).toBeNull();
    expect(document.activeElement).toBe(postDetail);
  });

  it("W16: keeps the count at 0 when it is already 0", async () => {
    await openDetail({ ...post, comment_count: 0 });

    await confirmDelete();

    expect(commentBox("my comment")).toBeUndefined();
    expect(findButton(container, "コメント 0")).toBeDefined();
  });
});
