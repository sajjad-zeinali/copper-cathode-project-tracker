import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getSupabaseClient, isSupabaseConfigured, syntheticEmail } from '../lib/supabaseClient';
import type { Member } from '../types/task';

/**
 * Session state (Phase 07C).
 *
 * Two truthful modes:
 *  - Authenticated: real Supabase session (username + password, mapped
 *    internally to a synthetic email that is never displayed). Identity and
 *    role come from the `profiles` row loaded with the session — never from
 *    client-supplied claims beyond the verified Auth session itself.
 *  - Local preview (only when Supabase is NOT configured): the Phase 07A
 *    inspection shell over fixture data. Explicitly NOT sign-in; all
 *    mutations stay disabled there.
 *
 * Frontend route gating is a UX boundary only; real access control is
 * enforced server-side by RLS + RPC guards.
 */
export type SessionState =
  | { mode: 'loading' }
  | { mode: 'unauthenticated' }
  | { mode: 'authenticated'; userId: string; profile: Member }
  | { mode: 'preview'; previewMemberId: string | null };

interface SessionContextValue {
  session: SessionState;
  /** Auth uuid when authenticated, fixture member id in preview, else null. */
  currentUserId: string | null;
  /** Loaded profile when authenticated; null otherwise. */
  profile: Member | null;
  isAuthenticated: boolean;
  isPreview: boolean;
  /** True while the initial session/profile load is in flight (configured mode). */
  authLoading: boolean;
  /** True when a Supabase backend is configured (env vars present). */
  backendConfigured: boolean;
  signIn: (username: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  enterPreview: (memberId: string | null) => void;
  exitToLogin: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

async function loadProfile(userId: string): Promise<Member | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client
    .from('profiles')
    .select('id, username, display_name, is_owner, is_coordinator, theme_preference')
    .eq('id', userId)
    .single();
  if (error || !data) return null;
  const row = data as {
    id: string;
    username: string;
    display_name: string;
    is_owner: boolean;
    is_coordinator?: boolean;
    theme_preference: string;
  };
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    isOwner: row.is_owner,
    isCoordinator: row.is_coordinator === true,
    themePreference: row.theme_preference,
  };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const configured = isSupabaseConfigured();
  const [session, setSession] = useState<SessionState>(() =>
    configured ? { mode: 'loading' } : { mode: 'unauthenticated' },
  );
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!configured) return;
    const client = getSupabaseClient();
    if (!client) return;

    let cancelled = false;
    // Sequence guard: profile loads are async, so a slow load for an older
    // auth event (e.g. just before sign-out) must not overwrite the newer
    // state when it finally resolves.
    let sequence = 0;
    const applySession = async (userId: string | null) => {
      const ticket = ++sequence;
      const isCurrent = () => !cancelled && mountedRef.current && ticket === sequence;
      if (!userId) {
        if (isCurrent()) setSession({ mode: 'unauthenticated' });
        return;
      }
      const profile = await loadProfile(userId);
      if (!isCurrent()) return;
      if (!profile) {
        // Authenticated but no profile row: fail closed — end the orphan
        // Auth session (as signIn does) and show the login surface rather
        // than rendering a half-session that loops on every reload.
        await client.auth.signOut().catch(() => undefined);
        if (isCurrent()) setSession({ mode: 'unauthenticated' });
        return;
      }
      setSession({ mode: 'authenticated', userId, profile });
    };

    client.auth.getSession().then(({ data }) => {
      if (!cancelled) void applySession(data.session?.user?.id ?? null);
    }).catch(() => {
      sequence += 1;
      if (!cancelled && mountedRef.current) setSession({ mode: 'unauthenticated' });
    });

    const { data: { subscription } } = client.auth.onAuthStateChange((_event, sess) => {
      void applySession(sess?.user?.id ?? null);
    });
    return () => {
      cancelled = true;
      subscription?.unsubscribe();
    };
  }, [configured]);

  const signIn = useCallback(async (username: string, password: string) => {
    const client = getSupabaseClient();
    if (!client) throw new Error('Backend is not configured in this build.');
    const { data, error } = await client.auth.signInWithPassword({
      email: syntheticEmail(username),
      password,
    });
    if (error || !data.user) {
      // Generic message: never reveal whether the username or password was wrong.
      throw new Error('Invalid username or password.');
    }
    const profile = await loadProfile(data.user.id);
    if (!profile) {
      await client.auth.signOut().catch(() => undefined);
      throw new Error('This account has no profile. Contact the project owner.');
    }
    if (mountedRef.current) setSession({ mode: 'authenticated', userId: data.user.id, profile });
  }, []);

  const signOut = useCallback(async () => {
    const client = getSupabaseClient();
    if (client) await client.auth.signOut().catch(() => undefined);
    if (mountedRef.current) setSession({ mode: 'unauthenticated' });
  }, []);

  const enterPreview = useCallback((memberId: string | null) => {
    setSession({ mode: 'preview', previewMemberId: memberId });
  }, []);

  const exitToLogin = useCallback(() => {
    setSession({ mode: 'unauthenticated' });
  }, []);

  const value = useMemo<SessionContextValue>(() => {
    const isAuthenticated = session.mode === 'authenticated';
    const isPreview = session.mode === 'preview';
    return {
      session,
      currentUserId: isAuthenticated ? session.userId : isPreview ? session.previewMemberId : null,
      profile: isAuthenticated ? session.profile : null,
      isAuthenticated,
      isPreview,
      authLoading: session.mode === 'loading',
      backendConfigured: configured,
      signIn,
      signOut,
      enterPreview,
      exitToLogin,
    };
  }, [session, configured, signIn, signOut, enterPreview, exitToLogin]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside <SessionProvider>.');
  return ctx;
}
