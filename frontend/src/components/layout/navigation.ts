import type { ComponentType } from "react";
import type { LucideProps } from "lucide-react";
import { Home, PencilLine, User } from "lucide-react";

export type NavItem = {
  id: "timeline" | "question" | "profile";
  label: string;
  shortLabel: string;
  path: string;
  icon: ComponentType<LucideProps>;
};

// タブは "/" にだけある。/users/... の画面ではどのメニューも選択中にしない。
export function currentTab(pathname: string, search: string) {
  if (pathname !== "/") {
    return null;
  }
  return new URLSearchParams(search).get("tab") ?? "timeline";
}

export const navItems: NavItem[] = [
  { id: "timeline", label: "ホーム", shortLabel: "Home", path: "/", icon: Home },
  { id: "question", label: "問題", shortLabel: "Quiz", path: "/?tab=question", icon: PencilLine },
  { id: "profile", label: "プロフィール", shortLabel: "Me", path: "/?tab=profile", icon: User },
];
