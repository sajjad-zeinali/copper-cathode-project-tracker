import type { ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useSession } from '../context/SessionContext';
import { useTheme } from '../context/ThemeContext';
import type { Member } from '../types/task';
import { CheckCircleIcon, DocumentIcon, GridIcon, ListIcon, MoonIcon, SunIcon, UserIcon } from './icons';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: GridIcon, end: true },
  { to: '/tasks', label: 'All Tasks', icon: ListIcon, end: false },
  { to: '/my-tasks', label: 'My Tasks', icon: UserIcon, end: false },
  { to: '/reviews', label: 'Reviews', icon: CheckCircleIcon, end: false },
  { to: '/decisions', label: 'Decisions', icon: DocumentIcon, end: false },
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
      <span className="theme-toggle-label">{theme === 'dark' ? 'Light' : 'Dark'}</span>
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
    <div className={`app-shell${!isAuthenticated ? ' is-preview' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">Cu</div>
          <p className="brand-title">Copper Project</p>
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
              <span className="session-line">
                <span>{profile.isOwner ? 'Owner' : 'Member'}</span>
                <button type="button" className="text-button" onClick={handleSignOut}>
                  Sign out
                </button>
              </span>
            </p>
          ) : isPreview ? (
            <p className="session-note">
              <span>Local preview — not signed in</span>
              <span className="session-line">
                {currentMember && <span>Previewing as {currentMember.displayName}</span>}
                <button type="button" className="text-button" onClick={handleExit}>
                  Back to login
                </button>
              </span>
            </p>
          ) : (
            <p className="session-note">
              <span>Not signed in</span>
            </p>
          )}
          <ThemeToggle />
        </div>
      </aside>

      <div className="main-column">
        {!isAuthenticated && (
          <p className="fixture-banner" role="note">
            Local preview — sample data, changes disabled.
          </p>
        )}
        <main className="page-main">{children}</main>
      </div>
    </div>
  );
}
