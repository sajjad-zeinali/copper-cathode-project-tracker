import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider, useSession } from './SessionContext';

const ALI = '11111111-1111-1111-1111-111111111111';

// Controllable stub client: getSession reports a signed-in session, the
// profile query returns a promise the test resolves by hand, and the auth
// state callback is captured so tests can emit sign-out events.
const holder = vi.hoisted(() => ({
  client: null as unknown,
  authCallback: null as ((event: string, sess: { user: { id: string } } | null) => void) | null,
  signOutCalls: 0,
}));

vi.mock('../lib/supabaseClient', () => ({
  getSupabaseClient: () => holder.client,
  isSupabaseConfigured: () => true,
  getSyntheticEmailDomain: () => 'cop.com',
  bareUsername: (u: string) => u.trim().toLowerCase(),
  syntheticEmail: (u: string) => `${u.trim().toLowerCase()}@cop.com`,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const PROFILE_RESULT = {
  data: { id: ALI, username: 'ali', display_name: 'Ali', is_owner: false, theme_preference: 'system' },
  error: null,
};

function makeStubClient(profilePromise: Promise<unknown>) {
  return {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: ALI } } }, error: null }),
      onAuthStateChange: (cb: typeof holder.authCallback) => {
        holder.authCallback = cb;
        return { data: { subscription: { unsubscribe() { /* noop */ } } } };
      },
      signOut: async () => {
        holder.signOutCalls += 1;
        return { error: null };
      },
      signInWithPassword: async () => ({ data: { user: null }, error: { message: 'no' } }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: () => profilePromise,
        }),
      }),
    }),
  };
}

function Probe() {
  const { session, authLoading } = useSession();
  const label = authLoading ? 'loading' : session.mode;
  return <div>{session.mode === 'authenticated' ? `${label}:${session.profile.displayName}` : label}</div>;
}

function renderProbe() {
  return render(
    <SessionProvider>
      <Probe />
    </SessionProvider>,
  );
}

afterEach(() => {
  cleanup();
  holder.client = null;
  holder.authCallback = null;
  holder.signOutCalls = 0;
});

describe('SessionProvider restore races', () => {
  it('authenticates when the profile load resolves normally', async () => {
    holder.client = makeStubClient(Promise.resolve(PROFILE_RESULT));
    renderProbe();
    expect(await screen.findByText('authenticated:Ali')).toBeTruthy();
  });

  it('ignores a stale profile load that resolves after sign-out', async () => {
    const d = deferred<typeof PROFILE_RESULT>();
    holder.client = makeStubClient(d.promise);
    renderProbe();

    // Session restore is in flight (profile pending)…
    expect(screen.getByText('loading')).toBeTruthy();
    await act(async () => {
      await Promise.resolve();
    });

    // …then a sign-out event lands before the profile query resolves.
    await act(async () => {
      holder.authCallback?.('SIGNED_OUT', null);
    });
    expect(screen.getByText('unauthenticated')).toBeTruthy();

    // The stale profile load resolves late and must not resurrect the session.
    await act(async () => {
      d.resolve(PROFILE_RESULT);
    });
    expect(screen.getByText('unauthenticated')).toBeTruthy();
    expect(screen.queryByText('authenticated:Ali')).toBeNull();
  });

  it('ends an orphan Auth session that has no profile row', async () => {
    holder.client = makeStubClient(Promise.resolve({ data: null, error: { message: 'Row not found' } }));
    renderProbe();
    expect(await screen.findByText('unauthenticated')).toBeTruthy();
    expect(holder.signOutCalls).toBeGreaterThanOrEqual(1);
  });
});
