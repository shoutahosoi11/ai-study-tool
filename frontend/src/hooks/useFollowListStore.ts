import { create } from "zustand";
import type { FollowListResponse, FollowListUser } from "../types/user";

type LoadedFollowList = {
  users: FollowListUser[];
  nextCursor?: string;
  scrollY: number;
};

// number は、成功を記録した順の番号。読み込みより後の変更かどうかの判定に使う。
type FollowChange = { isFollowing: boolean; number: number };

type FollowListStore = {
  // 鍵は、clearedCount、履歴の1件（location.key）、人、一覧の種類ごと。「戻る」で同じ一覧を元の位置に出すために使う。
  // メモリにだけ持つので、ページの再読み込みでは残らない。
  lists: Record<string, LoadedFollowList | undefined>;
  // 記憶を消した回数。一覧の鍵に入れて、開いている一覧も作り直す。
  clearedCount: number;
  // フォローや解除の応答を待っている人。画面を移っても、その人のボタンは押せないままにする。
  pendingUserIds: Record<string, boolean | undefined>;
  // 人ごとの、最後に成功したフォローか解除。開いているプロフィールは、これが変わったら読み直す。
  followChanges: Record<string, FollowChange | undefined>;
  // 成功を記録した回数。自分のプロフィールは、これが変わったら人数を読み直す。
  followChangeCount: number;
};

export const useFollowListStore = create<FollowListStore>(() => ({
  lists: {},
  clearedCount: 0,
  pendingUserIds: {},
  followChanges: {},
  followChangeCount: 0,
}));

// followChangeCountAtRequest は読み込みを始めたときの followChangeCount。
export function addFollowListPage(listKey: string, page: FollowListResponse, followChangeCountAtRequest: number) {
  useFollowListStore.setState(function ({ lists, followChanges }) {
    // 読み込みを始めた後に成功した変更は、応答に入っていないことがあるので重ねる。
    const pageUsers = page.users.map(function (user) {
      const change = followChanges[user.id];
      return change && change.number > followChangeCountAtRequest
        ? { ...user, is_following: change.isFollowing }
        : user;
    });
    const list = lists[listKey] ?? { users: [], scrollY: 0 };
    return {
      lists: {
        ...lists,
        [listKey]: { ...list, users: [...list.users, ...pageUsers], nextCursor: page.next_cursor },
      },
    };
  });
}

// 戻り値は finishFollowRequest に渡す。
export function startFollowRequest(userId: string) {
  useFollowListStore.setState(({ pendingUserIds }) => ({ pendingUserIds: { ...pendingUserIds, [userId]: true } }));
  return useFollowListStore.getState().clearedCount;
}

// isFollowing は成功した後の状態。失敗したときは渡さない。
// 成功したら、覚えているすべての一覧でその人の行をそろえる。行は消さず、順番も変えない。
// 要求の後に記憶が消えていたら（ログイン中の利用者が変わったら）何も反映せず、false を返す。
export function finishFollowRequest(userId: string, clearedCountAtRequest: number, isFollowing?: boolean) {
  if (useFollowListStore.getState().clearedCount !== clearedCountAtRequest) return false;
  useFollowListStore.setState(function ({ lists, pendingUserIds, followChanges, followChangeCount }) {
    const stillPending = { ...pendingUserIds, [userId]: false };
    if (isFollowing === undefined) return { pendingUserIds: stillPending };
    const updatedLists = Object.entries(lists).map(function ([listKey, list]) {
      const users = list?.users.map((user) => (user.id === userId ? { ...user, is_following: isFollowing } : user));
      return [listKey, list && { ...list, users }];
    });
    const change = { isFollowing, number: followChangeCount + 1 };
    return {
      pendingUserIds: stillPending,
      lists: Object.fromEntries(updatedLists),
      followChanges: { ...followChanges, [userId]: change },
      followChangeCount: change.number,
    };
  });
  return true;
}

export function saveFollowListScroll(listKey: string, scrollY: number) {
  useFollowListStore.setState(function ({ lists }) {
    const list = lists[listKey];
    return list ? { lists: { ...lists, [listKey]: { ...list, scrollY } } } : {};
  });
}

export function clearFollowLists() {
  useFollowListStore.setState(({ clearedCount }) => ({
    lists: {},
    pendingUserIds: {},
    followChanges: {},
    clearedCount: clearedCount + 1,
  }));
}
