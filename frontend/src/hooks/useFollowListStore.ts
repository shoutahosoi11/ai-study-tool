import { create } from "zustand";
import type { FollowListResponse, FollowListUser } from "../types/user";

type LoadedFollowList = {
  users: FollowListUser[];
  nextCursor?: string;
  scrollY: number;
};

type FollowListStore = {
  // 鍵は、clearedCount、履歴の1件（location.key）、人、一覧の種類ごと。「戻る」で同じ一覧を元の位置に出すために使う。
  // メモリにだけ持つので、ページの再読み込みでは残らない。
  lists: Record<string, LoadedFollowList | undefined>;
  // 記憶を消した回数。一覧の鍵に入れて、開いている一覧も作り直す。
  clearedCount: number;
};

export const useFollowListStore = create<FollowListStore>(() => ({ lists: {}, clearedCount: 0 }));

export function addFollowListPage(listKey: string, page: FollowListResponse) {
  useFollowListStore.setState(function ({ lists }) {
    const list = lists[listKey] ?? { users: [], scrollY: 0 };
    return {
      lists: {
        ...lists,
        [listKey]: { ...list, users: [...list.users, ...page.users], nextCursor: page.next_cursor },
      },
    };
  });
}

export function saveFollowListScroll(listKey: string, scrollY: number) {
  useFollowListStore.setState(function ({ lists }) {
    const list = lists[listKey];
    return list ? { lists: { ...lists, [listKey]: { ...list, scrollY } } } : {};
  });
}

export function clearFollowLists() {
  useFollowListStore.setState(({ clearedCount }) => ({ lists: {}, clearedCount: clearedCount + 1 }));
}
