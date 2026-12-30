import { cleanup, render, screen, within } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider, useSession } from '../context/SessionContext';
import type { Member, Task } from '../types/task';
import { DashboardPage } from './DashboardPage';

// Unconfigured (preview-session) stub: DashboardPage only needs currentUserId.
vi.mock('../lib/supabaseClient', () => ({
  getSupabaseClient: () => null,
  isSupabaseConfigured: () => false,
  getSyntheticEmailDomain: () => '',
  bareUsername: (u: string) => u.trim().toLowerCase(),
  syntheticEmail: (u: string) => `${u.trim().toLowerCase()}@`,
}));

const MEMBERS: Member[] = [
  { id: 'ali', displayName: 'Ali', isOwner: false },
  { id: 'helia', displayName: 'Helia', isOwner: false },
  { id: 'sajjad', displayName: 'Sajjad', isOwner: true },
  { id: 'tahura', displayName: 'Tahura', isOwner: false },
];

const SAJJAD = 'sajjad';
const ALI = 'ali';
const HELIA = 'helia';
const TAHURA = 'tahura';

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: '9.9.9.9', title: 'Synthetic test task', description: '', expectedOutput: '',
    definitionOfDone: '', inputsText: '', hardDependencyIds: [], conditionalDependencyIds: [],
    conditionalInputsText: '', decRefs: [], gateText: '', collaborationText: '', skills: '',
    complexity: 'Low', mapRef: '', tags: [], parentId: '9.9.9', categoryL1: '9',
    categoryLabel: 'Synthetic', effort: { low: 1, mostLikely: 1, high: 1, expected: 1 },
    effortProvisional: false, sortOrder: 0, suggestedAssigneeId: null,
    status: 'not_started', actualExecutorId: null, contributors: [], reviewerId: null,
    blockedReason: null, telegramRef: null,
    ...overrides,
  };
}

const withHours = (expected: number) => ({ low: expected, mostLikely: expected, high: expected, expected });

/** Mirrors the reported live records (titles/sortOrder from the WBS, execution fields from the DB). */
const LIVE_SCENARIO: Task[] = [
  makeTask({
    id: '1.1.1.2', title: 'Define role functions (not persons)', sortOrder: 4, tags: ['[GRP]'],
    status: 'completed', suggestedAssigneeId: SAJJAD, actualExecutorId: SAJJAD,
    reviewerId: TAHURA, effort: withHours(2),
  }),
  makeTask({
    id: '1.1.2.1', title: 'Agree decision and approval procedure', sortOrder: 6, tags: ['[GRP]'],
    status: 'under_review', suggestedAssigneeId: SAJJAD, actualExecutorId: SAJJAD,
    hardDependencyIds: ['1.1.1.2'],
  }),
  makeTask({
    id: '1.2.1.4', title: 'Obtain Peters & Timmerhaus textbook access', sortOrder: 12, tags: ['[COND]'],
    status: 'under_review', suggestedAssigneeId: ALI, actualExecutorId: ALI,
    contributors: [SAJJAD],
  }),
  makeTask({
    id: '1.5.1.1', title: 'Define project file structure procedure', sortOrder: 36,
    status: 'under_review', suggestedAssigneeId: SAJJAD, actualExecutorId: SAJJAD,
  }),
];

function PreviewMember({ memberId, children }: { memberId: string; children: ReactNode }) {
  const { enterPreview } = useSession();
  useEffect(() => enterPreview(memberId), [enterPreview, memberId]);
  return <>{children}</>;
}

function renderDashboard(tasks: Task[], members: Member[] = MEMBERS) {
  return render(
    <SessionProvider>
      <MemoryRouter>
        <DashboardPage tasks={tasks} members={members} />
      </MemoryRouter>
    </SessionProvider>,
  );
}

function renderDashboardAs(tasks: Task[], memberId: string, members: Member[] = MEMBERS) {
  return render(
    <SessionProvider>
      <PreviewMember memberId={memberId}>
        <MemoryRouter>
          <DashboardPage tasks={tasks} members={members} />
        </MemoryRouter>
      </PreviewMember>
    </SessionProvider>,
  );
}

function section(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

function sectionTaskIds(name: string): string[] {
  return within(section(name)).queryAllByRole('listitem')
    .map((li) => li.querySelector('.task-id-plain')?.textContent ?? '');
}

const myTaskIds = () => sectionTaskIds('My Tasks');
const waitingIds = () => sectionTaskIds('Waiting for review');

function pendingReviewCount(): number {
  const label = screen.getByText('Pending your review');
  const value = label.parentElement?.querySelector('.summary-value')?.textContent ?? '';
  return Number(value);
}

afterEach(() => cleanup());

describe('Dashboard individual team progress', () => {
  it('shows all four members at once with percent, hours and progress bars, in team order', () => {
    renderDashboard([
      makeTask({ id: 'a-done', suggestedAssigneeId: 'ali', actualExecutorId: 'ali', status: 'completed', effort: withHours(5) }),
      makeTask({ id: 'a-open', suggestedAssigneeId: 'ali', effort: withHours(165) }),
      makeTask({ id: 'h-done', suggestedAssigneeId: 'helia', actualExecutorId: 'helia', status: 'completed', effort: withHours(50) }),
      makeTask({ id: 't-open', suggestedAssigneeId: 'tahura', effort: withHours(20) }),
      // Completed by Ali but suggested to Sajjad: leaves Sajjad's workload and
      // is credited to Ali's completed hours and workload.
      makeTask({ id: 's-by-ali', suggestedAssigneeId: 'sajjad', actualExecutorId: 'ali', status: 'completed', effort: withHours(10) }),
    ]);

    const sectionEl = screen.getByRole('region', { name: 'Individual Team Progress' });
    const rows = within(sectionEl).getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Tahura'),
      expect.stringContaining('Helia'),
      expect.stringContaining('Sajjad'),
      expect.stringContaining('Ali'),
    ]);
    // Ali: 5h self-completed + 10h reassigned = 15h of 180h = 8.3%; Helia 50/50 = 100%.
    expect(within(sectionEl).getByText('8.3%')).toBeTruthy();
    expect(within(sectionEl).getByText('15h of 180h')).toBeTruthy();
    expect(within(sectionEl).getByText('100.0%')).toBeTruthy();
    expect(within(sectionEl).getByText('50h of 50h')).toBeTruthy();
    // Tahura 0%; Sajjad has no eligible workload after the completed-by-other exclusion.
    expect(within(sectionEl).getByText('0.0%')).toBeTruthy();
    expect(within(sectionEl).getByText('0h of 20h')).toBeTruthy();
    expect(within(sectionEl).getByText('—')).toBeTruthy();
    expect(within(sectionEl).getByText('No eligible workload')).toBeTruthy();
    expect(screen.queryByText(/NaN|Infinity/)).toBeNull();

    const bars = within(sectionEl).getAllByRole('progressbar');
    expect(bars).toHaveLength(4);
    const values = bars.map((b) => Number(b.getAttribute('aria-valuenow')));
    expect(values).toHaveLength(4);
    expect(values).toContain(100);
    expect(values).toContain(0);
    expect(values.some((v) => Math.abs(v - (15 / 180) * 100) < 1e-9)).toBe(true);
    for (const v of values) {
      if (!Number.isNaN(v)) expect(v).toBeLessThanOrEqual(100);
    }
  });

  it('credits a completed task to its Actual Executor rather than its Suggested Assignee', () => {
    renderDashboard([
      makeTask({ id: 'h-by-s', suggestedAssigneeId: 'helia', actualExecutorId: 'sajjad', status: 'completed', effort: withHours(2.5) }),
      makeTask({ id: 'h-open', suggestedAssigneeId: 'helia', effort: withHours(7.5) }),
      makeTask({ id: 's-self', suggestedAssigneeId: 'sajjad', actualExecutorId: 'sajjad', status: 'completed', effort: withHours(1.5) }),
      makeTask({ id: 's-open', suggestedAssigneeId: 'sajjad', effort: withHours(8.5) }),
    ]);
    const sectionEl = screen.getByRole('region', { name: 'Individual Team Progress' });
    // Helia: 2.5h suggested-to-her work completed by Sajjad leaves her workload.
    expect(within(sectionEl).getByText('0h of 7.5h')).toBeTruthy();
    expect(within(sectionEl).getByText('0.0%')).toBeTruthy();
    // Sajjad: 2.5h reassigned + 1.5h self-completed = 4h of 12.5h = 32.0%.
    expect(within(sectionEl).getByText('4h of 12.5h')).toBeTruthy();
    expect(within(sectionEl).getByText('32.0%')).toBeTruthy();
  });

  it('shows all four members with an empty state when there is no data at all', () => {
    renderDashboard([]);
    const sectionEl = screen.getByRole('region', { name: 'Individual Team Progress' });
    expect(within(sectionEl).getAllByRole('listitem')).toHaveLength(4);
    expect(within(sectionEl).getAllByText('No eligible workload')).toHaveLength(4);
    expect(screen.queryByText(/NaN|Infinity/)).toBeNull();
    // Overall project progress panel is still present and unchanged in zero-state.
    expect(screen.getByText('Project progress')).toBeTruthy();
    expect(screen.getByText('Weighted Progress')).toBeTruthy();
  });
});

describe('Dashboard My Tasks and Waiting for review', () => {
  it('matches Sajjad live-data scenario: owned tasks only, no eligible reviews, unchanged sections', () => {
    renderDashboardAs(LIVE_SCENARIO, SAJJAD);

    expect(myTaskIds()).toEqual(['1.1.2.1', '1.5.1.1']);
    expect(screen.queryByText('Obtain Peters & Timmerhaus textbook access')).toBeNull();
    expect(waitingIds()).toEqual([]);
    expect(pendingReviewCount()).toBe(0);
    expect(screen.getByText('No tasks are currently eligible for your review.')).toBeTruthy();

    // Existing dashboard sections and navigation remain intact.
    expect(screen.getByText('Project progress')).toBeTruthy();
    expect(within(section('Individual Team Progress')).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByRole('link', { name: 'Open My Tasks →' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Reviews →' })).toBeTruthy();
  });

  it('includes owned In Progress, Blocked and Under Review tasks, but excludes Completed', () => {
    renderDashboardAs([
      makeTask({ id: 'own-ip', sortOrder: 1, status: 'in_progress', suggestedAssigneeId: ALI, actualExecutorId: SAJJAD }),
      makeTask({ id: 'own-blocked', sortOrder: 2, status: 'blocked', suggestedAssigneeId: ALI, actualExecutorId: SAJJAD, blockedReason: 'Waiting on source data' }),
      makeTask({ id: 'own-review', sortOrder: 3, status: 'under_review', suggestedAssigneeId: ALI, actualExecutorId: SAJJAD }),
      makeTask({ id: 'own-done', sortOrder: 4, status: 'completed', suggestedAssigneeId: ALI, actualExecutorId: SAJJAD, reviewerId: TAHURA }),
    ], SAJJAD);

    expect(myTaskIds()).toEqual(['own-ip', 'own-blocked', 'own-review']);
    expect(waitingIds()).toEqual([]);
    expect(pendingReviewCount()).toBe(0);
  });

  it('excludes contributor-only tasks in In Progress and Not Started states', () => {
    renderDashboardAs([
      makeTask({ id: 'contrib-ip', sortOrder: 1, status: 'in_progress', suggestedAssigneeId: ALI, actualExecutorId: ALI, contributors: [SAJJAD] }),
      makeTask({ id: 'contrib-new', sortOrder: 2, status: 'not_started', suggestedAssigneeId: SAJJAD, actualExecutorId: null, contributors: [SAJJAD] }),
      makeTask({ id: 'owned', sortOrder: 3, status: 'in_progress', suggestedAssigneeId: ALI, actualExecutorId: SAJJAD }),
    ], SAJJAD);

    expect(myTaskIds()).toEqual(['owned']);
    expect(waitingIds()).toEqual([]);
  });

  it('excludes suggested-assignee-only and reviewer-only tasks from My Tasks', () => {
    renderDashboardAs([
      makeTask({ id: 'suggested-only', sortOrder: 1, status: 'not_started', suggestedAssigneeId: SAJJAD }),
      // reviewerId is the approver field, not an assignment; A4 eligibility still applies.
      makeTask({ id: 'reviewer-only', sortOrder: 2, status: 'under_review', suggestedAssigneeId: ALI, actualExecutorId: ALI, reviewerId: SAJJAD }),
    ], SAJJAD);

    expect(myTaskIds()).toEqual([]);
    expect(screen.getByText('No tasks started by you yet.')).toBeTruthy();
    expect(waitingIds()).toEqual(['reviewer-only']);
    expect(pendingReviewCount()).toBe(1);
  });

  it('shows eligible Under Review tasks executed by other members and keeps count and list in sync', () => {
    renderDashboardAs([
      makeTask({ id: 'eligible-1', sortOrder: 1, status: 'under_review', suggestedAssigneeId: ALI, actualExecutorId: ALI }),
      makeTask({ id: 'eligible-2', sortOrder: 2, status: 'under_review', suggestedAssigneeId: TAHURA, actualExecutorId: TAHURA }),
      makeTask({ id: 'owned', sortOrder: 3, status: 'in_progress', suggestedAssigneeId: ALI, actualExecutorId: SAJJAD }),
    ], SAJJAD);

    expect(waitingIds()).toEqual(['eligible-1', 'eligible-2']);
    expect(pendingReviewCount()).toBe(2);
    expect(myTaskIds()).toEqual(['owned']);
  });

  it('respects executor, contributor and [COL] direct-hard-dependency author ineligibility with disjoint sections', () => {
    const dep = makeTask({
      id: 'dep', sortOrder: 1, status: 'completed',
      suggestedAssigneeId: SAJJAD, actualExecutorId: SAJJAD, reviewerId: TAHURA,
    });
    renderDashboardAs([
      dep,
      makeTask({ id: 'executor-review', sortOrder: 2, status: 'under_review', suggestedAssigneeId: SAJJAD, actualExecutorId: SAJJAD }),
      makeTask({ id: 'contributor-review', sortOrder: 3, status: 'under_review', suggestedAssigneeId: ALI, actualExecutorId: ALI, contributors: [SAJJAD] }),
      makeTask({ id: 'col-dep-review', sortOrder: 4, status: 'under_review', tags: ['[COL]'], hardDependencyIds: ['dep'], suggestedAssigneeId: HELIA, actualExecutorId: HELIA }),
      makeTask({ id: 'eligible-review', sortOrder: 5, status: 'under_review', suggestedAssigneeId: ALI, actualExecutorId: ALI }),
    ], SAJJAD);

    expect(myTaskIds()).toEqual(['executor-review']);
    expect(waitingIds()).toEqual(['eligible-review']);
    expect(pendingReviewCount()).toBe(1);
    const shown = [...myTaskIds(), ...waitingIds()];
    expect(new Set(shown).size).toBe(shown.length);
  });

  it('uses the same eligibility predicate for count and list, with a five-item display cap', () => {
    renderDashboardAs(
      Array.from({ length: 7 }, (_, i) => makeTask({
        id: `eligible-${i}`, title: `Eligible review ${i}`, sortOrder: i + 1,
        status: 'under_review', suggestedAssigneeId: ALI,
        actualExecutorId: i % 2 === 0 ? ALI : TAHURA,
      })),
      SAJJAD,
    );

    expect(pendingReviewCount()).toBe(7);
    expect(waitingIds()).toEqual(['eligible-0', 'eligible-1', 'eligible-2', 'eligible-3', 'eligible-4']);
    expect(myTaskIds()).toEqual([]);
  });

  it('caps My Tasks at five owned active tasks in canonical WBS order', () => {
    renderDashboardAs(
      Array.from({ length: 7 }, (_, i) => makeTask({
        id: `owned-${i}`, sortOrder: 20 - i, status: 'in_progress',
        suggestedAssigneeId: ALI, actualExecutorId: SAJJAD,
      })),
      SAJJAD,
    );

    expect(myTaskIds()).toEqual(['owned-6', 'owned-5', 'owned-4', 'owned-3', 'owned-2']);
    expect(waitingIds()).toEqual([]);
    expect(pendingReviewCount()).toBe(0);
  });

  it('reports zero pending reviews when no member is selected', () => {
    renderDashboard(LIVE_SCENARIO);

    expect(pendingReviewCount()).toBe(0);
    expect(waitingIds()).toEqual([]);
    expect(screen.getByText('No tasks are currently eligible for your review.')).toBeTruthy();
    expect(screen.getByText('Choose a member on the login page to see their tasks.')).toBeTruthy();
  });
});
