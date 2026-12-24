import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { makeFakeSupabase } from './test/fakeSupabase';

// Mutable mock holder: null client = Phase 07A unconfigured (fixture) mode;
// a fake client = Phase 07C configured mode. No network in either case.
const mocks = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('./lib/supabaseClient', () => ({
  getSupabaseClient: () => mocks.client,
  isSupabaseConfigured: () => mocks.client !== null,
  getSyntheticEmailDomain: () => 'cop.com',
  // Mirrors the real bareUsername/syntheticEmail contract (see
  // src/lib/supabaseClient.test.ts for the unmocked unit tests).
  bareUsername: (u: string) => {
    const t = u.trim().toLowerCase();
    const at = t.indexOf('@');
    return at >= 0 ? t.slice(0, at) : t;
  },
  syntheticEmail: (u: string) => {
    const t = u.trim().toLowerCase();
    const at = t.indexOf('@');
    return `${at >= 0 ? t.slice(0, at) : t}@cop.com`;
  },
}));

function renderApp(hash = '#/login') {
  window.location.hash = hash;
  return render(<App />);
}

async function enterPreview() {
  const button = await screen.findByRole('button', { name: 'Preview shell locally' });
  // The button renders before member data arrives (and stays disabled until
  // then); clicking it early is a no-op, so wait for it to enable first.
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button);
}

beforeEach(() => {
  mocks.client = null;
  window.localStorage.clear();
  document.documentElement.dataset.theme = 'light';
  window.location.hash = '';
});

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

describe('login boundary (Phase 07A: no fake auth)', () => {
  it('shows the login surface and validates username/password locally', async () => {
    renderApp();
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Username is required.')).toBeTruthy();
    expect(screen.getByText('Password is required.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'someone' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Password must be at least 10 characters.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long-enough-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText(/did not sign you in/)).toBeTruthy();
    // Still on the login page: local validation never signs anyone in.
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeTruthy();
  });

  it('redirects protected routes to login while unauthenticated', async () => {
    renderApp('#/tasks');
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeTruthy();
  });

  it('toggles the theme and caches the choice for this browser', async () => {
    renderApp();
    const toggle = await screen.findByRole('button', { name: 'Switch to dark theme' });
    fireEvent.click(toggle);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem('copper-theme')).toBe('dark');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to light theme' }));
    expect(document.documentElement.dataset.theme).toBe('light');
  });
});

describe('preview shell navigation', () => {
  it('enters the dashboard with truthful zero-state numbers, then navigates', async () => {
    renderApp();
    await enterPreview();

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    // The zero-state fixture has 233 tasks; the total appears in the
    // completion detail and the status legend.
    expect(screen.getAllByText(/233/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Weighted Progress')).toBeTruthy();
    expect(screen.getAllByText('0.0%').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Local preview — not signed in')).toBeTruthy();

    fireEvent.click(screen.getByRole('link', { name: 'All Tasks' }));
    expect(await screen.findByRole('heading', { name: 'All Tasks' })).toBeTruthy();
    expect(screen.getByText('WBS tree')).toBeTruthy();
  });

  it('searches tasks by ID and title, and shows an empty state for no matches', async () => {
    renderApp();
    await enterPreview();
    fireEvent.click(screen.getByRole('link', { name: 'All Tasks' }));
    await screen.findByRole('heading', { name: 'All Tasks' });

    const search = screen.getByPlaceholderText('Search by task ID or title…');
    fireEvent.change(search, { target: { value: '1.1.1.1' } });
    expect(await screen.findByText('1 matching task')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Confirm member identities for the cover page' })).toBeTruthy();

    fireEvent.change(search, { target: { value: 'no-such-task-xyz' } });
    expect(await screen.findByText('No tasks match these filters')).toBeTruthy();

    fireEvent.change(search, { target: { value: '' } });
    fireEvent.change(search, { target: { value: 'verify HS' } });
    expect(await screen.findByText('1 matching task')).toBeTruthy();
  });

  it('opens Task Details with the required sections and disabled lifecycle actions', async () => {
    renderApp();
    await enterPreview();
    fireEvent.click(screen.getByRole('link', { name: 'All Tasks' }));
    await screen.findByRole('heading', { name: 'All Tasks' });

    fireEvent.change(screen.getByPlaceholderText('Search by task ID or title…'), {
      target: { value: '1.1.1.1' },
    });
    fireEvent.click(
      await screen.findByRole('link', { name: 'Confirm member identities for the cover page' }),
    );

    expect(await screen.findByRole('heading', { name: 'Confirm member identities for the cover page' })).toBeTruthy();
    for (const section of [
      'Description',
      'Expected Output',
      'Definition of Done',
      'Inputs',
      'Dependencies',
      'People and effort',
      'Review notes',
      'Activity history',
      'Lifecycle actions',
    ]) {
      expect(screen.getByRole('heading', { name: section }), section).toBeTruthy();
    }
    const startButton = screen.getByRole('button', { name: /Start task/ }) as HTMLButtonElement;
    expect(startButton.disabled).toBe(true);

    const main = screen.getByRole('main');
    expect(within(main).getAllByText(/Suggested Assignee \(advisory\)/).length).toBeGreaterThan(0);
    expect(within(main).getByText(/record the four names/)).toBeTruthy();
  });

  it('shows truthful empty states on My Tasks and Reviews in the zero-state fixture', async () => {
    renderApp();
    await enterPreview();

    fireEvent.click(screen.getByRole('link', { name: 'My Tasks' }));
    expect(await screen.findByRole('heading', { name: 'My Tasks' })).toBeTruthy();
    expect(screen.getByText('No member selected for preview')).toBeTruthy();

    fireEvent.click(screen.getByRole('link', { name: 'Reviews' }));
    expect(await screen.findByRole('heading', { name: 'Reviews' })).toBeTruthy();
    expect(screen.getAllByText('Nothing waiting for review').length).toBeGreaterThan(0);
  });
});

describe('configured backend mode (Phase 07C, mocked client)', () => {
  const ALI = '11111111-1111-1111-1111-111111111111';
  const SAJJAD = '33333333-3333-3333-3333-333333333333';

  function configuredFake(opts: { initialAuthUserId?: string } = {}) {
    const taskRow = (id: string, status: string, suggested: string, executor: string | null) => ({
      task_id: id, description: 'd', expected_output: 'o', definition_of_done: 'done',
      inputs_text: 'in', conditional_inputs_text: '—', skills: 's', complexity: 'Low',
      map_ref: 'M', collaboration_text: 'single', gate_text: '—', tags: [],
      effort_low: 1, effort_most_likely: 1.5, effort_high: 2, effort_expected: 1.5,
      effort_provisional: false, category_l1: '1', status,
      actual_executor_id: executor, suggested_assignee_id: suggested, reviewer_id: null,
      blocked_reason: null, telegram_ref_url: null,
    });
    return makeFakeSupabase({
      authUserId: ALI,
      initialAuthUserId: opts.initialAuthUserId,
      validPassword: 'correct-password',
      tables: {
        profiles: [
          { id: ALI, username: 'ali', display_name: 'Ali', is_owner: false, theme_preference: 'system' },
          { id: SAJJAD, username: 'sajjad', display_name: 'Sajjad', is_owner: true, theme_preference: 'system' },
        ],
        wbs_nodes: [
          { node_id: '1.0', title: 'Project Setup', level: 'L1', parent_id: null, sort_order: 0 },
          { node_id: '1.1.1.1', title: 'Confirm identities', level: 'L4', parent_id: '1.1.1', sort_order: 5 },
          { node_id: '1.1.1.2', title: 'Second task', level: 'L4', parent_id: '1.1.1', sort_order: 6 },
        ],
        tasks: [
          taskRow('1.1.1.1', 'not_started', SAJJAD, null),
          taskRow('1.1.1.2', 'not_started', ALI, null),
        ],
        task_dependencies: [],
        task_contributors: [],
        task_activity: [],
        task_reviews: [],
      },
    });
  }

  it('signs in with the synthetic email mapping, loads real data, and signs out', async () => {
    const fake = configuredFake();
    mocks.client = fake.client;
    renderApp('#/login');

    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Preview shell locally' })).toBeNull();

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'Ali' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    expect(fake.authCalls[0]).toMatchObject({ method: 'signInWithPassword', email: 'ali@cop.com' });
    expect(screen.getByText(/Signed in as/)).toBeTruthy();
    // 'Ali' appears in the sidebar session note and in Individual Team Progress.
    expect(screen.getAllByText('Ali').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeTruthy();
  });

  it('shows a generic error for a wrong password and stays on login', async () => {
    const fake = configuredFake();
    mocks.client = fake.client;
    renderApp('#/login');
    await screen.findByRole('heading', { name: 'Log in' });

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ali' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Invalid username or password.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeTruthy();
  });

  it('redirects protected routes to login when unauthenticated (configured)', async () => {
    mocks.client = configuredFake().client;
    renderApp('#/tasks');
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeTruthy();
  });

  it('fails closed when the signed-in account has no profile row', async () => {
    const fake = configuredFake();
    // Sign-in succeeds at Auth level, but no profiles row matches the user:
    // makeFakeSupabase returns authUserId ALI which IS in profiles, so point
    // the session at an unknown id by using a client whose profile lookup
    // finds nothing (authUserId not in tables).
    const orphan = makeFakeSupabase({
      authUserId: '99999999-9999-9999-9999-999999999999',
      validPassword: 'correct-password',
      tables: { profiles: [], wbs_nodes: [], tasks: [], task_dependencies: [], task_contributors: [], task_activity: [], task_reviews: [] },
    });
    void fake;
    mocks.client = orphan.client;
    renderApp('#/login');
    await screen.findByRole('heading', { name: 'Log in' });
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ali' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('This account has no profile. Contact the project owner.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeTruthy();
  });

  it('starts a task through the RPC from Task Details', async () => {
    const fake = configuredFake();
    mocks.client = fake.client;
    renderApp('#/login');
    await screen.findByRole('heading', { name: 'Log in' });
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ali' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    await screen.findByRole('heading', { name: 'Dashboard' });

    fireEvent.click(screen.getByRole('link', { name: 'All Tasks' }));
    await screen.findByRole('heading', { name: 'All Tasks' });
    fireEvent.change(screen.getByPlaceholderText('Search by task ID or title…'), {
      target: { value: '1.1.1.1' },
    });
    fireEvent.click(await screen.findByRole('link', { name: 'Confirm identities' }));
    await screen.findByRole('heading', { name: 'Confirm identities' });

    const loadingFlashes: string[] = [];
    const observer = new MutationObserver(() => {
      if (document.body.textContent?.includes('Loading project data…')) loadingFlashes.push('loading');
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });

    fireEvent.click(screen.getByRole('button', { name: 'Start task' }));
    expect(await screen.findByText('Task started. You are the Actual Executor.')).toBeTruthy();
    expect(fake.calls.filter((c) => c.rpc === 'start_task')).toEqual([
      { rpc: 'start_task', args: { p_task_id: '1.1.1.1' } },
    ]);
    // The post-mutation refresh reloads data without unmounting the page.
    await waitFor(() => expect(fake.calls.filter((c) => c.table === 'tasks').length).toBeGreaterThanOrEqual(2));
    expect(loadingFlashes).toEqual([]);
    expect(screen.getByText('Task started. You are the Actual Executor.')).toBeTruthy();
    observer.disconnect();
  });

  it('tells users to enter the username only, not their email address', async () => {
    mocks.client = configuredFake().client;
    renderApp('#/login');
    await screen.findByRole('heading', { name: 'Log in' });
    expect(screen.getAllByText(/username only/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/not your email address/i)).toBeTruthy();
    expect(screen.getAllByText(/added automatically/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByPlaceholderText(/Username only/)).toBeTruthy();
  });

  it('signs in when the full synthetic address is pasted into the username field', async () => {
    const fake = configuredFake();
    mocks.client = fake.client;
    renderApp('#/login');
    await screen.findByRole('heading', { name: 'Log in' });

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: '  ALI@cop.com ' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    expect(fake.authCalls[0]).toMatchObject({ method: 'signInWithPassword', email: 'ali@cop.com' });
  });

  it('rejects usernames with spaces and explains the expected format', async () => {
    mocks.client = configuredFake().client;
    renderApp('#/login');
    await screen.findByRole('heading', { name: 'Log in' });

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ali smith' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText(/username only — no email address, no spaces/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeTruthy();
  });

  it('redirects a restored session away from /login to the dashboard', async () => {
    mocks.client = configuredFake({ initialAuthUserId: ALI }).client;
    renderApp('#/login');
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeTruthy();
  });

  it('sends unknown routes to the dashboard when signed in, to login when not', async () => {
    mocks.client = configuredFake({ initialAuthUserId: ALI }).client;
    renderApp('#/bogus-route');
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    cleanup();

    mocks.client = configuredFake().client;
    renderApp('#/bogus-route');
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeTruthy();
  });

  it('describes the signed-in member on My Tasks (never as a preview)', async () => {
    mocks.client = configuredFake().client;
    renderApp('#/login');
    await screen.findByRole('heading', { name: 'Log in' });
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ali' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    await screen.findByRole('heading', { name: 'Dashboard' });

    fireEvent.click(screen.getByRole('link', { name: 'My Tasks' }));
    expect(await screen.findByRole('heading', { name: 'My Tasks' })).toBeTruthy();
    // The sidebar identifies the signed-in member on this page.
    expect(screen.getByText(/Signed in as/)).toBeTruthy();
    expect(screen.getAllByText('Ali').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Previewing as/)).toBeNull();
  });
});
