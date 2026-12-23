import type { ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useSession } from '../context/SessionContext';
import { useTheme } from '../context/ThemeContext';
import type { Member } from '../types/task';
import { CheckCircleIcon, GridIcon, ListIcon, MoonIcon, SunIcon, UserIcon } from './icons';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: GridIcon, end: true },
  { to: '/tasks', label: 'All Tasks', icon: ListIcon, end: false },
  { to: '/my-tasks', label: 'My Tasks', icon: UserIcon, end: false },
  { to: '/reviews', label: 'Reviews', icon: CheckCircleIcon, end: false },
] as const;

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button
      type="button"
      className="button button-secondary theme-toggle"
      onClick={toggleTheme}
      aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
    >
      {theme === 'dark' ? <SunIcon size={16} /> : <MoonIcon size={16} />}
      <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
    </button>
  );
}

export function AppShell({
  children,
  members,
}: {
  children: ReactNode;
  members: Member[];
}) {
  const { currentUserId, isPreview, isAuthenticated, profile, exitToLogin, signOut } = useSession();
  const navigate = useNavigate();
  const currentMember = members.find((m) => m.id === currentUserId) ?? null;

  const handleExit = () => {
    exitToLogin();
    navigate('/login');
  };

  const handleSignOut = async () => {
    await signOut();
    navigate('/login');
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">Cu</div>
          <div>
            <p className="brand-title">Copper Project</p>
            <p className="brand-subtitle">Feasibility task tracker</p>
          </div>
        </div>

        <nav className="side-nav" aria-label="Primary">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `side-nav-link${isActive ? ' active' : ''}`}
            >
              <item.icon />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          {isAuthenticated && profile ? (
            <p className="session-note">
              <span>Signed in as <strong>{profile.displayName}</strong></span>
              <span>{profile.isOwner ? 'Owner' : 'Member'}</span>
              <button type="button" className="text-button" onClick={handleSignOut}>
                Sign out
              </button>
            </p>
          ) : isPreview ? (
            <p className="session-note">
              <span className="preview-badge">Local preview — not signed in</span>
              {currentMember ? (
                <span>Previewing as {currentMember.displayName}</span>
              ) : (
                <span>No member selected</span>
              )}
              <button type="button" className="text-button" onClick={handleExit}>
                Back to login
              </button>
            </p>
          ) : (
            <p className="session-note">
              <span className="preview-badge">Not signed in</span>
            </p>
          )}
          <ThemeToggle />
        </div>
      </aside>

      <div className="main-column">
        <p className="fixture-banner" role="note">
          {isAuthenticated
            ? 'Connected to the disposable test backend. Data is live — lifecycle actions call the approved RPCs.'
            : 'Local fixture data generated from the approved WBS and Phase-06 assignment map. Execution state is a zero-state (all Not Started) — no backend is connected in this phase.'}
        </p>
        <main className="page-main">{children}</main>
      </div>
    </div>
  );
}
