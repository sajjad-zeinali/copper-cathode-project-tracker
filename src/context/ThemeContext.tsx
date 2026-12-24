import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getSupabaseClient } from '../lib/supabaseClient';
import { useSession } from './SessionContext';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'copper-theme';

function initialTheme(): Theme {
  // The inline bootstrap in index.html already set data-theme before React.
  const attr = document.documentElement.dataset.theme;
  if (attr === 'dark' || attr === 'light') return attr;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    // storage unavailable — fall through to OS preference
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * Theme state. Precedence: signed-in profile preference → this browser's
 * cached choice → operating-system preference (first visit). When
 * authenticated, toggles also persist to `profiles.theme_preference`
 * (permitted column) so the choice follows the user across devices;
 * localStorage remains only a per-browser cache/flash guard.
 * Must be rendered inside <SessionProvider>.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const { profile, isAuthenticated } = useSession();
  const [theme, setThemeState] = useState<Theme>(initialTheme);
  const lastProfileThemeRef = useRef<string | null>(null);

  const applyLocal = useCallback((next: Theme) => {
    setThemeState(next);
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Non-fatal: theme still applies for this session.
    }
  }, []);

  // Profile preference wins when it is explicit (not 'system').
  useEffect(() => {
    const pref = profile?.themePreference ?? null;
    if (pref && pref !== 'system' && pref !== lastProfileThemeRef.current) {
      lastProfileThemeRef.current = pref;
      if (pref === 'light' || pref === 'dark') applyLocal(pref);
    }
    if (!profile) lastProfileThemeRef.current = null;
  }, [profile, applyLocal]);

  const persistProfileTheme = useCallback(async (next: Theme) => {
    if (!isAuthenticated || !profile) return;
    const client = getSupabaseClient();
    if (!client) return;
    // RLS + column grants restrict this to the caller's own row/theme column.
    await client.from('profiles').update({ theme_preference: next }).eq('id', profile.id);
  }, [isAuthenticated, profile]);

  const setTheme = useCallback((next: Theme) => {
    applyLocal(next);
    void persistProfileTheme(next);
  }, [applyLocal, persistProfileTheme]);

  const toggleTheme = useCallback(() => {
    // Compute from current state (not inside the state updater) so the
    // storage/profile side effects run exactly once per click, even under
    // StrictMode's double-invocation of updaters in development.
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    applyLocal(next);
    void persistProfileTheme(next);
  }, [theme, applyLocal, persistProfileTheme]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const value = useMemo(() => ({ theme, toggleTheme, setTheme }), [theme, toggleTheme, setTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>.');
  return ctx;
}
