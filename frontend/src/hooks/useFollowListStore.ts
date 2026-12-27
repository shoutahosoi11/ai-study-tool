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

// 覚えているすべての一覧で、その人の行のフォロー状態をそろえる。行は消さず、順番も変えない。
// clearedCountAtRequest は要求を送ったときの値。その後に記憶が消えていたら（ログイン中の利用者が変わったら）反映しない。
export function setFollowingInFollowLists(userId: string, isFollowing: boolean, clearedCountAtRequest: number) {
  useFollowListStore.setState(function ({ lists, clearedCount }) {
    if (clearedCount !== clearedCountAtRequest) return {};
    const updatedLists = Object.entries(lists).map(function ([listKey, list]) {
      const users = list?.users.map((user) => (user.id === userId ? { ...user, is_following: isFollowing } : user));
      return [listKey, list && { ...list, users }];
    });
    return { lists: Object.fromEntries(updatedLists) };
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
