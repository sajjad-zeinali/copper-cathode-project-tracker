import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '../context/SessionContext';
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

function renderDashboard(tasks: Task[], members: Member[] = MEMBERS) {
  return render(
    <SessionProvider>
      <MemoryRouter>
        <DashboardPage tasks={tasks} members={members} />
      </MemoryRouter>
    </SessionProvider>,
  );
}

afterEach(() => cleanup());

describe('Dashboard individual team progress', () => {
  it('shows all four members at once with percent, hours and progress bars, in team order', () => {
    renderDashboard([
      makeTask({ id: 'a-done', suggestedAssigneeId: 'ali', actualExecutorId: 'ali', status: 'completed', effort: withHours(5) }),
      makeTask({ id: 'a-open', suggestedAssigneeId: 'ali', effort: withHours(165) }),
      makeTask({ id: 'h-done', suggestedAssigneeId: 'helia', actualExecutorId: 'helia', status: 'completed', effort: withHours(50) }),
      makeTask({ id: 't-open', suggestedAssigneeId: 'tahura', effort: withHours(20) }),
      // Completed by Ali but suggested to Sajjad: leaves Sajjad denominator, no credit anywhere.
      makeTask({ id: 's-by-ali', suggestedAssigneeId: 'sajjad', actualExecutorId: 'ali', status: 'completed', effort: withHours(10) }),
    ]);

    const section = screen.getByRole('region', { name: 'Individual Team Progress' });
    const rows = within(section).getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Tahura'),
      expect.stringContaining('Helia'),
      expect.stringContaining('Sajjad'),
      expect.stringContaining('Ali'),
    ]);
    // Ali: 5h of 170h = 2.9%; Helia 50/50 = 100%.
    expect(within(section).getByText('2.9%')).toBeTruthy();
    expect(within(section).getByText('5h of 170h')).toBeTruthy();
    expect(within(section).getByText('100.0%')).toBeTruthy();
    expect(within(section).getByText('50h of 50h')).toBeTruthy();
    // Tahura 0%; Sajjad has no eligible workload after the completed-by-other exclusion.
    expect(within(section).getByText('0.0%')).toBeTruthy();
    expect(within(section).getByText('0h of 20h')).toBeTruthy();
    expect(within(section).getByText('—')).toBeTruthy();
    expect(within(section).getByText('No eligible workload')).toBeTruthy();
    expect(screen.queryByText(/NaN|Infinity/)).toBeNull();

    const bars = within(section).getAllByRole('progressbar');
    expect(bars).toHaveLength(4);
    const values = bars.map((b) => Number(b.getAttribute('aria-valuenow')));
    expect(values).toHaveLength(4);
    expect(values).toContain(100);
    expect(values).toContain(0);
    expect(values.some((v) => Math.abs(v - (5 / 170) * 100) < 1e-9)).toBe(true);
    for (const v of values) {
      if (!Number.isNaN(v)) expect(v).toBeLessThanOrEqual(100);
    }
  });

  it('shows all four members with an empty state when there is no data at all', () => {
    renderDashboard([]);
    const section = screen.getByRole('region', { name: 'Individual Team Progress' });
    expect(within(section).getAllByRole('listitem')).toHaveLength(4);
    expect(within(section).getAllByText('No eligible workload')).toHaveLength(4);
    expect(screen.queryByText(/NaN|Infinity/)).toBeNull();
    // Overall project progress panel is still present and unchanged in zero-state.
    expect(screen.getByText('Project progress')).toBeTruthy();
    expect(screen.getByText('Weighted Progress')).toBeTruthy();
  });
});
