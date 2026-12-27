import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getApiErrorStatus } from "../api/errors";
import { fetchFollowList } from "../api/users";
import type { FollowListKind } from "../types/user";
import { addFollowListPage, saveFollowListScroll, useFollowListStore } from "./useFollowListStore";

// listKey が変わるときは、呼ぶ側が key を変えて画面ごと作り直す。
export function useFollowList(listKey: string, userId: string, kind: FollowListKind) {
  const list = useFollowListStore((state) => state.lists[listKey]);
  const [loading, setLoading] = useState(!list);
  const [error, setError] = useState("");
  // 最後に始めた読み込みの番号。閉じた後や、読み直した後に届いた古い応答を捨てる。
  const latestLoad = useRef(0);

  async function loadPage(cursor?: string) {
    const thisLoad = ++latestLoad.current;
    setLoading(true);
    setError("");
    const { followChangeCount } = useFollowListStore.getState();
    try {
      const page = await fetchFollowList(userId, kind, cursor);
      if (thisLoad !== latestLoad.current) return;
      addFollowListPage(listKey, page, followChangeCount);
    } catch (cause) {
      if (thisLoad !== latestLoad.current) return;
      // 400 は形の違うID。どちらのURLにも利用者がいない。
      const status = getApiErrorStatus(cause);
      const isMissingUser = !cursor && (status === 404 || status === 400);
      setError(isMissingUser ? "見つかりません" : "一覧の取得に失敗しました");
    }
    setLoading(false);
  }

  useEffect(function () {
    if (!list) {
      void loadPage();
    }
    return function () {
      latestLoad.current++;
    };
  }, []);

  // 新しく開いた一覧は先頭から、「戻る」で開いた一覧は元の位置から見せる。
  useLayoutEffect(function () {
    window.scrollTo(0, list?.scrollY ?? 0);

    // ブラウザの戻る・進むでは、この画面が外れる前にブラウザがスクロールを動かすことがある。
    // 動く前の popstate の時点で位置を控える。
    let scrollYAtPopState: number | undefined;
    function keepScrollY() {
      scrollYAtPopState = window.scrollY;
    }
    window.addEventListener("popstate", keepScrollY);
    return function () {
      window.removeEventListener("popstate", keepScrollY);
      saveFollowListScroll(listKey, scrollYAtPopState ?? window.scrollY);
      // popstate がないのは、押して次の画面へ進んだとき。移った先を先頭から見せる。
      if (scrollYAtPopState === undefined) window.scrollTo(0, 0);
    };
  }, []);

  function loadMore() {
    if (!loading && list?.nextCursor) {
      void loadPage(list.nextCursor);
    }
  }

  return { users: list?.users ?? [], loading, error, loadMore, hasMore: list?.nextCursor !== undefined };
}
