import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useParams, useSearchParams } from "react-router-dom";
import { ProtectedRoute } from "./components/common/ProtectedRoute";
import { AppShell } from "./components/layout/AppShell";
import { OnboardingGuide } from "./components/system/OnboardingGuide";
import { useFollowListStore } from "./hooks/useFollowListStore";
import {
  AdminAdMobPage,
  AdminBillingPage,
  AdminJobsPage,
  AdminLLMPage,
  AdminOverviewPage,
  AdminUserDetailPage,
  AdminUsersPage,
} from "./pages/admin/AdminPages";
import { LoginPage } from "./pages/auth/LoginPage";
import { SignupPage } from "./pages/auth/SignupPage";
import { ExtensionConnectPage } from "./pages/extension/ExtensionConnectPage";
import { FollowListPage } from "./pages/profile/FollowListPage";
import { ProfilePage } from "./pages/profile/ProfilePage";
import { UserProfilePage } from "./pages/profile/UserProfilePage";
import { QuestionPage } from "./pages/question/QuestionPage";
import { TimelinePage } from "./pages/timeline/TimelinePage";
import type { FollowListKind } from "./types/user";

// 画面を移っても AppShell を作り直さず、中で動く同期を最初からやり直さないように、1つの親ルートで描く。
function AppShellLayout() {
  return (
    <ProtectedRoute>
      <AppShell>
        <Outlet />
      </AppShell>
    </ProtectedRoute>
  );
}

function MainPage() {
  const [searchParams] = useSearchParams();
  const tab = searchParams.get("tab") ?? "timeline";

  return (
    <>
      <OnboardingGuide />
      {tab === "timeline" && <TimelinePage />}
      {tab === "question" && <QuestionPage />}
      {tab === "profile" && <ProfilePage />}
    </>
  );
}

function UserPage() {
  const { id = "" } = useParams();
  const clearedCount = useFollowListStore((state) => state.clearedCount);

  // 見ている人かログイン中の利用者が変わったら状態を作り直し、前の人への遅い応答を表示しない。
  return <UserProfilePage key={`${clearedCount}/${id}`} userId={id} />;
}

function UserFollowListPage({ kind }: { kind: FollowListKind }) {
  const { id = "" } = useParams();
  const location = useLocation();
  const clearedCount = useFollowListStore((state) => state.clearedCount);
  const listKey = `${clearedCount}/${location.key}/${id}/${kind}`;

  // 一覧かログイン中の利用者が変わったら状態を作り直し、前の一覧への遅い応答を表示しない。
  return <FollowListPage key={listKey} listKey={listKey} userId={id} kind={kind} />;
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route
          path="/extension/connect"
          element={
            <ProtectedRoute>
              <ExtensionConnectPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <ProtectedRoute>
              <AdminOverviewPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/users"
          element={
            <ProtectedRoute>
              <AdminUsersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/users/:id"
          element={
            <ProtectedRoute>
              <AdminUserDetailPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/llm"
          element={
            <ProtectedRoute>
              <AdminLLMPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/jobs"
          element={
            <ProtectedRoute>
              <AdminJobsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/billing"
          element={
            <ProtectedRoute>
              <AdminBillingPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/admob"
          element={
            <ProtectedRoute>
              <AdminAdMobPage />
            </ProtectedRoute>
          }
        />
        <Route element={<AppShellLayout />}>
          <Route path="/" element={<MainPage />} />
          <Route path="/users/:id" element={<UserPage />} />
          <Route path="/users/:id/following" element={<UserFollowListPage kind="following" />} />
          <Route path="/users/:id/followers" element={<UserFollowListPage kind="followers" />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
