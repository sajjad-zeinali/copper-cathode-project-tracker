import { useMemo, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { ScrollToTop } from './components/ScrollToTop';
import { ErrorState, LoadingState } from './components/ui';
import { SessionProvider, useSession } from './context/SessionContext';
import { ThemeProvider } from './context/ThemeContext';
import { getDecisionRepository } from './data/decisionRepository';
import { getTaskRepository } from './data/repository';
import { useDecisions } from './lib/useDecisions';
import { useProjectData, type ProjectData } from './lib/useTasks';
import { AllTasksPage } from './pages/AllTasksPage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { MyTasksPage } from './pages/MyTasksPage';
import { ProjectDecisionsPage } from './pages/ProjectDecisionsPage';
import { ReviewsPage } from './pages/ReviewsPage';
import { TaskDetailsPage } from './pages/TaskDetailsPage';

/**
 * UX route boundary only: unauthenticated visitors see the login page.
 * This is NOT a security boundary — real access control is enforced by
 * Supabase RLS/RPCs. Local preview (unconfigured builds only) is explicitly
 * not sign-in.
 */
function RequireSession({ children }: { children: ReactNode }) {
  const { authLoading, isAuthenticated, isPreview } = useSession();
  if (authLoading) return <LoadingState label="Restoring your session…" />;
  if (!isAuthenticated && !isPreview) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

/**
 * Login route: an already signed-in (or previewing) visitor landing here —
 * e.g. after a session restore or a bookmarked /login link — goes straight
 * to the dashboard instead of seeing a sign-in form for a live session.
 */
function LoginRoute({ members, membersReady }: { members: ProjectData['members']; membersReady: boolean }) {
  const { authLoading, isAuthenticated, isPreview } = useSession();
  if (authLoading) return <LoadingState label="Restoring your session…" />;
  if (isAuthenticated || isPreview) return <Navigate to="/" replace />;
  return <LoginPage members={members} membersReady={membersReady} />;
}

/** Dashboard only: recorded decisions determine which DEC gates permit execution. */
function DashboardRoute({ data, enabled }: { data: ProjectData; enabled: boolean }) {
  const decisions = useDecisions(enabled);
  const recordedDecisionIds = useMemo(
    () => new Set((decisions.decisions ?? []).map((d) => d.decisionId)),
    [decisions.decisions],
  );
  return (
    <DashboardPage
      tasks={data.tasks}
      members={data.members}
      recordedDecisionIds={recordedDecisionIds}
    />
  );
}

function RoutedApp() {
  const session = useSession();
  const dataEnabled = !session.backendConfigured || session.isAuthenticated || session.isPreview;
  const { data, status, error, retry, refresh } = useProjectData(dataEnabled);
  const members = data?.members ?? [];
  const repository = getTaskRepository() ?? undefined;
  const decisionRepository = getDecisionRepository();
  const canRecordDecisions = session.isAuthenticated && session.profile?.isCoordinator === true;

  const shell = (page: (data: ProjectData) => ReactNode) => (
    <RequireSession>
      <AppShell members={members}>
        {status === 'loading' && <LoadingState label="Loading project data…" />}
        {status === 'error' && <ErrorState message={error ?? 'Failed to load project data.'} onRetry={retry} />}
        {status === 'ready' && data && page(data)}
      </AppShell>
    </RequireSession>
  );

  return (
    <Routes>
      <Route path="/login" element={<LoginRoute members={members} membersReady={status === 'ready'} />} />
      <Route path="/" element={shell((d) => <DashboardRoute data={d} enabled={dataEnabled} />)} />
      <Route path="/tasks" element={shell((d) => <AllTasksPage tasks={d.tasks} nodes={d.nodes} members={d.members} />)} />
      <Route
        path="/tasks/:taskId"
        element={shell((d) => (
          <TaskDetailsPage
            tasks={d.tasks}
            members={d.members}
            nodes={d.nodes}
            repository={repository}
            currentUserId={session.currentUserId}
            currentIsOwner={session.profile?.isOwner ?? false}
            canMutate={session.isAuthenticated}
            onDataChange={refresh}
          />
        ))}
      />
      <Route path="/my-tasks" element={shell((d) => <MyTasksPage tasks={d.tasks} members={d.members} />)} />
      <Route path="/reviews" element={shell((d) => <ReviewsPage tasks={d.tasks} members={d.members} />)} />
      <Route
        path="/decisions"
        element={shell((d) => (
          <ProjectDecisionsPage
            repository={decisionRepository}
            canWrite={canRecordDecisions}
            enabled={dataEnabled}
            members={d.members}
          />
        ))}
      />
      <Route
        path="*"
        element={
          session.authLoading
            ? <LoadingState label="Restoring your session…" />
            : <Navigate to={session.isAuthenticated || session.isPreview ? '/' : '/login'} replace />
        }
      />
    </Routes>
  );
}

export default function App() {
  return (
    <SessionProvider>
      <ThemeProvider>
        <HashRouter>
          <ScrollToTop />
          <RoutedApp />
        </HashRouter>
      </ThemeProvider>
    </SessionProvider>
  );
}
