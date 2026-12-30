import { cleanup, render, screen } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider, useSession } from '../context/SessionContext';
import type { Member, Task } from '../types/task';
import { ReviewsPage } from './ReviewsPage';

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
];

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: '1.1.1.1', title: 'Synthetic task', description: '', expectedOutput: '',
    definitionOfDone: '', inputsText: '', hardDependencyIds: [], conditionalDependencyIds: [],
    conditionalInputsText: '', decRefs: [], gateText: '', collaborationText: '', skills: '',
    complexity: 'Low', mapRef: '', tags: [], parentId: '1.1.1', categoryL1: '1',
    categoryLabel: 'Synthetic', effort: { low: 1, mostLikely: 1, high: 1, expected: 1 },
    effortProvisional: false, sortOrder: 0, suggestedAssigneeId: null,
    status: 'under_review', actualExecutorId: null, contributors: [], reviewerId: null,
    blockedReason: null, telegramRef: null,
    ...overrides,
  };
}

function PreviewMember({ children }: { children: ReactNode }) {
  const { enterPreview } = useSession();
  useEffect(() => enterPreview('ali'), [enterPreview]);
  return <>{children}</>;
}

function renderReviews(tasks: Task[], previewAsAli = false) {
  return render(
    <SessionProvider>
      {previewAsAli ? (
        <PreviewMember>
          <MemoryRouter>
            <ReviewsPage tasks={tasks} members={MEMBERS} />
          </MemoryRouter>
        </PreviewMember>
      ) : (
        <MemoryRouter>
          <ReviewsPage tasks={tasks} members={MEMBERS} />
        </MemoryRouter>
      )}
    </SessionProvider>,
  );
}

afterEach(() => cleanup());

describe('ReviewsPage eligibility display', () => {
  const tasks = [
    makeTask({ id: 'a', title: 'Executed by Ali', actualExecutorId: 'ali' }),
    makeTask({ id: 'b', title: 'Executed by Helia', actualExecutorId: 'helia' }),
  ];

  it('explains that eligibility cannot be checked when no member is selected', () => {
    renderReviews(tasks);
    expect(screen.getAllByText('Eligibility could not be checked.')).toHaveLength(2);
    expect(screen.queryByText('Eligible to review')).toBeNull();
  });

  it('distinguishes eligible and ineligible pending reviews without changing workflow', () => {
    renderReviews(tasks, true);
    expect(screen.getAllByText('Eligible to approve')).toHaveLength(1);
    expect(screen.getAllByText('Not eligible')).toHaveLength(1);
    expect(screen.getByText(/You are the Actual Executor of this task/)).toBeTruthy();
    expect(screen.getByText(/2 submitted · 1 eligible for you to review · 1 eligible to approve/)).toBeTruthy();
  });

  it('labels an A4-eligible task with incomplete hard dependencies as review-eligible but not approvable', () => {
    const openDep = makeTask({ id: 'open-dep', status: 'in_progress', actualExecutorId: 'ali', title: 'Open dependency' });
    const blockedApproval = makeTask({
      id: 'blocked-approval', title: 'A3-blocked review', actualExecutorId: 'helia',
      hardDependencyIds: ['open-dep'],
    });
    const readyApproval = makeTask({
      id: 'ready-approval', title: 'Approvable review', actualExecutorId: 'helia',
    });

    renderReviews([openDep, blockedApproval, readyApproval], true);

    expect(screen.getByText(/2 submitted · 2 eligible for you to review · 1 eligible to approve/)).toBeTruthy();
    expect(screen.getAllByText('Eligible to approve')).toHaveLength(1);
    expect(screen.getAllByText('Eligible to review — approval blocked')).toHaveLength(1);
    expect(screen.getByText('Approval waits until all direct hard dependencies are Completed.')).toBeTruthy();
    expect(screen.queryByText('Not eligible')).toBeNull();
  });
});
