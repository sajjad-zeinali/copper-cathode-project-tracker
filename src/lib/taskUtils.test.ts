import { describe, expect, it } from 'vitest';
import {
  NO_ACTUAL_EXECUTOR,
  approvableReviewsFor,
  dashboardPersonalQueues,
  dashboardStats,
  dependencyStatus,
  downstreamIds,
  filterTasks,
  individualTeamProgress,
  myTasks,
  pendingReviewsFor,
  reviewEligibility,
  tasksById,
} from './taskUtils';
import type { Member, Task, TaskFilter } from '../types/task';

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: '9.9.9.9',
    title: 'Synthetic test task',
    description: '',
    expectedOutput: '',
    definitionOfDone: '',
    inputsText: '',
    hardDependencyIds: [],
    conditionalDependencyIds: [],
    conditionalInputsText: '',
    decRefs: [],
    gateText: '',
    collaborationText: '',
    skills: '',
    complexity: 'Low',
    mapRef: '',
    tags: [],
    parentId: '9.9.9',
    categoryL1: '9',
    categoryLabel: 'Synthetic',
    effort: { low: 1, mostLikely: 1, high: 1, expected: 1 },
    effortProvisional: false,
    sortOrder: 0,
    suggestedAssigneeId: null,
    status: 'not_started',
    actualExecutorId: null,
    contributors: [],
    reviewerId: null,
    blockedReason: null,
    telegramRef: null,
    ...overrides,
  };
}

const EMPTY: TaskFilter = {
  query: '',
  categoryL1: null,
  status: null,
  suggestedAssigneeId: null,
  actualExecutorId: null,
};

describe('dashboardStats', () => {
  it('computes counts and weighted progress with the approved 735.5 denominator', () => {
    const tasks = [
      makeTask({ id: '1', status: 'completed', effort: { low: 100, mostLikely: 147.1, high: 200, expected: 147.1 } }),
      makeTask({ id: '2', status: 'completed', effort: { low: 1, mostLikely: 1, high: 1, expected: 1 } }),
      makeTask({ id: '3', status: 'in_progress' }),
      makeTask({ id: '4', status: 'under_review' }),
      makeTask({ id: '5', status: 'blocked' }),
      makeTask({ id: '6', status: 'not_started' }),
    ];
    const stats = dashboardStats(tasks);
    expect(stats.total).toBe(6);
    expect(stats.completed).toBe(2);
    expect(stats.inProgress).toBe(1);
    expect(stats.underReview).toBe(1);
    expect(stats.blocked).toBe(1);
    expect(stats.notStarted).toBe(1);
    expect(stats.completionPercent).toBeCloseTo((2 / 6) * 100, 6);
    expect(stats.completedEffort).toBeCloseTo(148.1, 6);
    expect(stats.weightedPercent).toBeCloseTo((148.1 / 735.5) * 100, 6);
  });

  it('is a truthful zero-state when nothing is completed', () => {
    const stats = dashboardStats([makeTask({ id: '1' }), makeTask({ id: '2' })]);
    expect(stats.completed).toBe(0);
    expect(stats.weightedPercent).toBe(0);
    expect(stats.notStarted).toBe(2);
  });
});

describe('individualTeamProgress', () => {
  const members: Member[] = [
    { id: 'tahura', displayName: 'Tahura', isOwner: false },
    { id: 'helia', displayName: 'Helia', isOwner: false },
    { id: 'sajjad', displayName: 'Sajjad', isOwner: true },
    { id: 'ali', displayName: 'Ali', isOwner: false },
  ];
  const byId = (tasks: Task[]) => new Map(individualTeamProgress(tasks, members).map((p) => [p.memberId, p]));
  const task = (id: string, expected: number, overrides: Partial<Task> = {}) =>
    makeTask({ id, effort: { low: expected, mostLikely: expected, high: expected, expected }, ...overrides });

  it('case 1+5: 5h completed by self out of 170h suggested is ~2.94%, in both numerator and denominator', () => {
    const progress = byId([
      task('done', 5, { suggestedAssigneeId: 'ali', actualExecutorId: 'ali', status: 'completed' }),
      task('open', 165, { suggestedAssigneeId: 'ali', status: 'not_started' }),
    ]);
    const ali = progress.get('ali')!;
    expect(ali.completedEffort).toBeCloseTo(5, 6);
    expect(ali.eligibleEffort).toBeCloseTo(170, 6);
    expect(ali.percent).toBeCloseTo(2.941176, 4);
  });

  it('case 2+6: a task suggested to A completed by B moves out of A and into B numerator and denominator', () => {
    const progress = byId([
      task('a-by-b', 10, { suggestedAssigneeId: 'ali', actualExecutorId: 'helia', status: 'completed' }),
      task('a-open', 90, { suggestedAssigneeId: 'ali', status: 'not_started' }),
      task('b-open', 40, { suggestedAssigneeId: 'helia', status: 'in_progress', actualExecutorId: 'helia' }),
    ]);
    const ali = progress.get('ali')!;
    expect(ali.completedEffort).toBe(0);
    expect(ali.eligibleEffort).toBeCloseTo(90, 6);
    expect(ali.percent).toBe(0);
    const helia = progress.get('helia')!;
    expect(helia.completedEffort).toBeCloseTo(10, 6);
    expect(helia.eligibleEffort).toBeCloseTo(50, 6);
    expect(helia.percent).toBeCloseTo(20, 6);
  });

  it('case 3: a task suggested to A merely started by B stays in A denominator', () => {
    const progress = byId([
      task('started-by-b', 50, { suggestedAssigneeId: 'ali', actualExecutorId: 'helia', status: 'in_progress' }),
    ]);
    const ali = progress.get('ali')!;
    expect(ali.eligibleEffort).toBeCloseTo(50, 6);
    expect(ali.completedEffort).toBe(0);
    expect(ali.percent).toBe(0);
  });

  it('case 4: submitted/under-review (and blocked) tasks never count in the numerator', () => {
    const progress = byId([
      task('review', 30, { suggestedAssigneeId: 'ali', actualExecutorId: 'ali', status: 'under_review' }),
      task('blocked', 20, { suggestedAssigneeId: 'ali', actualExecutorId: 'ali', status: 'blocked' }),
    ]);
    const ali = progress.get('ali')!;
    expect(ali.completedEffort).toBe(0);
    expect(ali.eligibleEffort).toBeCloseTo(50, 6);
    expect(ali.percent).toBe(0);
  });

  it('case 7: no eligible workload yields percent null, never NaN/Infinity', () => {
    const progress = byId([task('other', 10, { suggestedAssigneeId: 'ali', status: 'not_started' })]);
    const tahura = progress.get('tahura')!;
    expect(tahura.completedEffort).toBe(0);
    expect(tahura.eligibleEffort).toBe(0);
    expect(tahura.percent).toBeNull();
  });

  it('case 8: all four members appear (in input order) even with zero tasks/progress', () => {
    const progress = individualTeamProgress([], members);
    expect(progress.map((p) => p.displayName)).toEqual(['Tahura', 'Helia', 'Sajjad', 'Ali']);
    for (const p of progress) {
      expect(p.completedEffort).toBe(0);
      expect(p.percent).toBeNull();
    }
    const withWorkload = individualTeamProgress(
      members.map((m, i) => task(`t${i}`, 10, { suggestedAssigneeId: m.id })),
      members,
    );
    expect(withWorkload.map((p) => p.percent)).toEqual([0, 0, 0, 0]);
  });

  it('percent is 100 (never above) when every owned task was completed by its owner', () => {
    const progress = byId([
      task('a', 60, { suggestedAssigneeId: 'sajjad', actualExecutorId: 'sajjad', status: 'completed' }),
      task('b', 40, { suggestedAssigneeId: 'sajjad', actualExecutorId: 'sajjad', status: 'completed' }),
      task('c', 25, { suggestedAssigneeId: 'sajjad', actualExecutorId: 'ali', status: 'completed' }),
    ]);
    // Sajjad: 100h self-completed; 25h reassigned out leaves his workload.
    const sajjad = progress.get('sajjad')!;
    expect(sajjad.completedEffort).toBeCloseTo(100, 6);
    expect(sajjad.eligibleEffort).toBeCloseTo(100, 6);
    expect(sajjad.percent).toBe(100);
    expect(sajjad.percent!).toBeLessThanOrEqual(100);
    // Ali completed c even though it was suggested to Sajjad: 25h of 25h.
    const ali = progress.get('ali')!;
    expect(ali.completedEffort).toBeCloseTo(25, 6);
    expect(ali.eligibleEffort).toBeCloseTo(25, 6);
    expect(ali.percent).toBe(100);
  });

  it('credits a task suggested to Helia but completed by Sajjad to Sajjad only', () => {
    const progress = byId([
      task('h-by-s', 2.1, { suggestedAssigneeId: 'helia', actualExecutorId: 'sajjad', status: 'completed' }),
      task('h-open', 10, { suggestedAssigneeId: 'helia', status: 'not_started' }),
      task('s-self', 1.5, { suggestedAssigneeId: 'sajjad', actualExecutorId: 'sajjad', status: 'completed' }),
      task('s-open', 8.5, { suggestedAssigneeId: 'sajjad', status: 'not_started' }),
    ]);
    const helia = progress.get('helia')!;
    expect(helia.completedEffort).toBeCloseTo(0, 6);
    expect(helia.eligibleEffort).toBeCloseTo(10, 6);
    expect(helia.percent).toBe(0);
    const sajjad = progress.get('sajjad')!;
    expect(sajjad.completedEffort).toBeCloseTo(3.6, 6);
    expect(sajjad.eligibleEffort).toBeCloseTo(12.1, 6);
    expect(sajjad.percent).toBeCloseTo((3.6 / 12.1) * 100, 6);
    expect(progress.get('ali')!.completedEffort).toBe(0);
    expect(progress.get('tahura')!.completedEffort).toBe(0);
  });

  it('credits a task suggested to Ali but completed by Tahura to Tahura only', () => {
    const progress = byId([
      task('a-by-t', 4, { suggestedAssigneeId: 'ali', actualExecutorId: 'tahura', status: 'completed' }),
      task('a-open', 6, { suggestedAssigneeId: 'ali', status: 'not_started' }),
      task('t-open', 10, { suggestedAssigneeId: 'tahura', status: 'not_started' }),
    ]);
    expect(progress.get('ali')!.eligibleEffort).toBeCloseTo(6, 6);
    expect(progress.get('ali')!.completedEffort).toBe(0);
    expect(progress.get('tahura')!.completedEffort).toBeCloseTo(4, 6);
    expect(progress.get('tahura')!.eligibleEffort).toBeCloseTo(14, 6);
    expect(progress.get('tahura')!.percent).toBeCloseTo((4 / 14) * 100, 6);
  });

  it('keeps a task suggested to one member but started by another with the suggested member', () => {
    const progress = byId([
      task('a-started-by-t', 12, { suggestedAssigneeId: 'ali', actualExecutorId: 'tahura', status: 'in_progress' }),
      task('a-submitted-by-t', 8, { suggestedAssigneeId: 'ali', actualExecutorId: 'tahura', status: 'under_review' }),
    ]);
    expect(progress.get('ali')!.eligibleEffort).toBeCloseTo(20, 6);
    expect(progress.get('ali')!.completedEffort).toBe(0);
    expect(progress.get('tahura')!.eligibleEffort).toBe(0);
    expect(progress.get('tahura')!.completedEffort).toBe(0);
    expect(progress.get('tahura')!.percent).toBeNull();
  });

  it('keeps a completed task with a missing Actual Executor in the suggested workload, with no completed credit', () => {
    const progress = individualTeamProgress([
      task('no-executor', 7, { suggestedAssigneeId: 'helia', actualExecutorId: null, status: 'completed' }),
      task('h-open', 3, { suggestedAssigneeId: 'helia', status: 'not_started' }),
      task('orphan-no-executor', 5, { suggestedAssigneeId: null, actualExecutorId: null, status: 'completed' }),
    ], members);
    for (const p of progress) {
      expect(p.completedEffort, p.memberId).toBe(0);
    }
    // The 7h stays in Helia's denominator; the 5h with no suggested assignee belongs to nobody.
    expect(progress.find((p) => p.memberId === 'helia')!.eligibleEffort).toBeCloseTo(10, 6);
    expect(progress.find((p) => p.memberId === 'helia')!.percent).toBe(0);
    expect(progress.reduce((sum, p) => sum + p.eligibleEffort, 0)).toBeCloseTo(10, 6);

    // A member whose only workload is a null-executor Completed task has 0%, not null.
    const sole = byId([task('sole-no-executor', 4, { suggestedAssigneeId: 'tahura', actualExecutorId: null, status: 'completed' })]);
    expect(sole.get('tahura')!.eligibleEffort).toBeCloseTo(4, 6);
    expect(sole.get('tahura')!.completedEffort).toBe(0);
    expect(sole.get('tahura')!.percent).toBe(0);
  });

  it('transfers workload and completed credit to a valid team-member executor, including with no suggested assignee', () => {
    const progress = byId([
      task('h-by-s', 6.6, { suggestedAssigneeId: 'helia', actualExecutorId: 'sajjad', status: 'completed' }),
      task('h-open', 175.6, { suggestedAssigneeId: 'helia', status: 'not_started' }),
      task('null-suggested-by-t', 2, { suggestedAssigneeId: null, actualExecutorId: 'tahura', status: 'completed' }),
    ]);
    expect(progress.get('helia')!.eligibleEffort).toBeCloseTo(175.6, 6);
    expect(progress.get('helia')!.completedEffort).toBe(0);
    const sajjad = progress.get('sajjad')!;
    expect(sajjad.completedEffort).toBeCloseTo(6.6, 6);
    expect(sajjad.eligibleEffort).toBeCloseTo(6.6, 6);
    expect(sajjad.percent).toBe(100);
    const tahura = progress.get('tahura')!;
    expect(tahura.completedEffort).toBeCloseTo(2, 6);
    expect(tahura.eligibleEffort).toBeCloseTo(2, 6);
    expect(tahura.percent).toBe(100);
  });

  it('excludes completed tasks with a non-member Actual Executor from all denominators and numerators', () => {
    const progress = individualTeamProgress([
      task('ghost-from-helia', 4, { suggestedAssigneeId: 'helia', actualExecutorId: 'ghost', status: 'completed' }),
      task('h-open', 6, { suggestedAssigneeId: 'helia', status: 'not_started' }),
      task('ghost-no-suggested', 3, { suggestedAssigneeId: null, actualExecutorId: 'ghost', status: 'completed' }),
    ], members);
    for (const p of progress) {
      expect(p.completedEffort, p.memberId).toBe(0);
    }
    expect(progress.find((p) => p.memberId === 'helia')!.eligibleEffort).toBeCloseTo(6, 6);
    expect(progress.find((p) => p.memberId === 'helia')!.percent).toBe(0);
    expect(progress.reduce((sum, p) => sum + p.eligibleEffort, 0)).toBeCloseTo(6, 6);
  });

  it('reproduces the live Helia 177.6h -> 175.6h shift when 1.2.3.1 (2.0h) becomes Completed', () => {
    const remainingHelia = task('helia-remaining', 175.6, { suggestedAssigneeId: 'helia', status: 'not_started' });
    const completed_1412 = task('1.4.1.2', 2.1, { suggestedAssigneeId: 'helia', actualExecutorId: 'sajjad', status: 'completed' });
    const completed_1421 = task('1.4.2.1', 2.5, { suggestedAssigneeId: 'helia', actualExecutorId: 'sajjad', status: 'completed' });
    const underReview_1231 = task('1.2.3.1', 2.0, { suggestedAssigneeId: 'helia', actualExecutorId: 'sajjad', status: 'under_review' });
    const completed_1231 = task('1.2.3.1', 2.0, { suggestedAssigneeId: 'helia', actualExecutorId: 'sajjad', status: 'completed' });

    expect(byId([underReview_1231, completed_1412, completed_1421, remainingHelia]).get('helia')!.eligibleEffort)
      .toBeCloseTo(177.6, 6);
    const after = byId([completed_1231, completed_1412, completed_1421, remainingHelia]);
    expect(after.get('helia')!.eligibleEffort).toBeCloseTo(175.6, 6);
    expect(after.get('sajjad')!.completedEffort).toBeCloseTo(6.6, 6);
    expect(after.get('sajjad')!.eligibleEffort).toBeCloseTo(6.6, 6);
  });

  it('handles multiple reassigned completed tasks and reciprocal reassignments without double counting', () => {
    const progress = individualTeamProgress([
      task('h-by-s1', 2, { suggestedAssigneeId: 'helia', actualExecutorId: 'sajjad', status: 'completed' }),
      task('h-by-s2', 3, { suggestedAssigneeId: 'helia', actualExecutorId: 'sajjad', status: 'completed' }),
      task('s-by-h', 4, { suggestedAssigneeId: 'sajjad', actualExecutorId: 'helia', status: 'completed' }),
      task('a-by-t', 5, { suggestedAssigneeId: 'ali', actualExecutorId: 'tahura', status: 'completed' }),
      task('self-s', 6, { suggestedAssigneeId: 'sajjad', actualExecutorId: 'sajjad', status: 'completed' }),
      task('open-h', 10, { suggestedAssigneeId: 'helia', status: 'not_started' }),
    ], members);
    const expected: Record<string, { done: number; eligible: number }> = {
      tahura: { done: 5, eligible: 5 },
      helia: { done: 4, eligible: 14 }, // 4 executed + 10 suggested open
      sajjad: { done: 11, eligible: 11 }, // 2+3+6 executed; 4 suggested out
      ali: { done: 0, eligible: 0 },
    };
    for (const p of progress) {
      expect(p.completedEffort, p.memberId).toBeCloseTo(expected[p.memberId].done, 6);
      expect(p.eligibleEffort, p.memberId).toBeCloseTo(expected[p.memberId].eligible, 6);
      expect(p.percent, p.memberId).toBeCloseTo(
        expected[p.memberId].eligible > 0
          ? (expected[p.memberId].done / expected[p.memberId].eligible) * 100
          : 0,
        6,
      );
    }
    expect(progress.reduce((s, p) => s + p.completedEffort, 0)).toBeCloseTo(20, 6);
    expect(progress.reduce((s, p) => s + p.eligibleEffort, 0)).toBeCloseTo(30, 6);
  });

  it('handles zero-hour and missing-effort tasks without NaN/Infinity and reports zero-denominator as null', () => {
    const progress = individualTeamProgress([
      task('zero-self', 0, { suggestedAssigneeId: 'ali', actualExecutorId: 'ali', status: 'completed' }),
      task('zero-reassigned', 0, { suggestedAssigneeId: 'ali', actualExecutorId: 'sajjad', status: 'completed' }),
      task('missing-effort', undefined as unknown as number, {
        suggestedAssigneeId: 'ali', actualExecutorId: 'sajjad', status: 'completed',
      }),
    ], members);
    for (const p of progress) {
      expect(Number.isFinite(p.completedEffort), p.memberId).toBe(true);
      expect(Number.isFinite(p.eligibleEffort), p.memberId).toBe(true);
      expect(p.completedEffort, p.memberId).toBe(0);
      expect(p.eligibleEffort, p.memberId).toBe(0);
      expect(p.percent, p.memberId).toBeNull();
    }
  });

  it('reconciles every task exactly once across the four members and keeps percentages exact', () => {
    const tasks = [
      task('h-by-s', 2.5, { suggestedAssigneeId: 'helia', actualExecutorId: 'sajjad', status: 'completed' }),
      task('a-by-t', 3.5, { suggestedAssigneeId: 'ali', actualExecutorId: 'tahura', status: 'completed' }),
      task('s-self', 4, { suggestedAssigneeId: 'sajjad', actualExecutorId: 'sajjad', status: 'completed' }),
      task('null-suggested', 1, { suggestedAssigneeId: null, actualExecutorId: 'ali', status: 'completed' }),
      task('no-executor', 2, { suggestedAssigneeId: 'tahura', actualExecutorId: null, status: 'completed' }),
      task('open-h', 5, { suggestedAssigneeId: 'helia', actualExecutorId: 'sajjad', status: 'in_progress' }),
      task('open-s', 6, { suggestedAssigneeId: 'sajjad', status: 'not_started' }),
      task('open-a', 7, { suggestedAssigneeId: 'ali', status: 'blocked' }),
      task('open-t', 8, { suggestedAssigneeId: 'tahura', status: 'under_review', actualExecutorId: 'tahura' }),
      task('unknown-executor', 9, { suggestedAssigneeId: 'helia', actualExecutorId: 'ghost', status: 'completed' }),
    ];
    const progress = individualTeamProgress(tasks, members);
    // Every task with a member owner contributes to exactly one denominator;
    // completed tasks with a known member executor contribute to exactly one numerator.
    const memberIds = new Set(members.map((m) => m.id));
    const owner = (t: Task): string | null => {
      if (t.status !== 'completed' || t.actualExecutorId === null) return t.suggestedAssigneeId;
      return memberIds.has(t.actualExecutorId) ? t.actualExecutorId : null;
    };
    const expectedDenominator = tasks.reduce(
      (sum, t) => sum + (owner(t) && memberIds.has(owner(t)!) ? t.effort.expected : 0),
      0,
    );
    const expectedNumerator = tasks.reduce(
      (sum, t) => sum + (t.status === 'completed' && t.actualExecutorId && memberIds.has(t.actualExecutorId) ? t.effort.expected : 0),
      0,
    );
    expect(progress.reduce((s, p) => s + p.eligibleEffort, 0)).toBeCloseTo(expectedDenominator, 6);
    expect(progress.reduce((s, p) => s + p.completedEffort, 0)).toBeCloseTo(expectedNumerator, 6);
    for (const p of progress) {
      expect(p.completedEffort).toBeLessThanOrEqual(p.eligibleEffort);
      expect(p.percent).toBe(p.eligibleEffort > 0 ? (p.completedEffort / p.eligibleEffort) * 100 : null);
    }
    expect(progress.find((p) => p.memberId === 'sajjad')!.completedEffort).toBeCloseTo(6.5, 6);
    expect(progress.find((p) => p.memberId === 'sajjad')!.eligibleEffort).toBeCloseTo(12.5, 6);
    // no-executor (2h suggested to Tahura) stays in Tahura's denominator with no credit;
    // unknown-executor (9h suggested to Helia) is excluded from every member.
    expect(progress.find((p) => p.memberId === 'tahura')!.eligibleEffort).toBeCloseTo(13.5, 6);
    expect(progress.find((p) => p.memberId === 'tahura')!.completedEffort).toBeCloseTo(3.5, 6);
    expect(progress.find((p) => p.memberId === 'helia')!.eligibleEffort).toBeCloseTo(5, 6);
  });

  it('leaves the overall dashboardStats weighted progress unchanged', () => {
    const tasks = [
      task('done', 147.1, { suggestedAssigneeId: 'ali', actualExecutorId: 'ali', status: 'completed' }),
      task('open', 10, { suggestedAssigneeId: 'ali', status: 'not_started' }),
    ];
    expect(dashboardStats(tasks).weightedPercent).toBeCloseTo((147.1 / 735.5) * 100, 6);
    expect(dashboardStats(tasks).completedEffort).toBeCloseTo(147.1, 6);
  });
});

describe('filterTasks', () => {
  const tasks = [
    makeTask({ id: '1.1.1.1', title: 'Alpha task', categoryL1: '1', suggestedAssigneeId: 'ali' }),
    makeTask({ id: '2.2.2.2', title: 'Beta task', categoryL1: '2', status: 'completed', actualExecutorId: 'helia', suggestedAssigneeId: 'sajjad' }),
    makeTask({ id: '3.3.3.3', title: 'Alpha follow-up', categoryL1: '1', status: 'in_progress', actualExecutorId: 'ali', suggestedAssigneeId: 'ali' }),
  ];

  it('searches by task ID and by title (case-insensitive)', () => {
    expect(filterTasks(tasks, { ...EMPTY, query: '2.2' }).map((t) => t.id)).toEqual(['2.2.2.2']);
    expect(filterTasks(tasks, { ...EMPTY, query: 'ALPHA' }).map((t) => t.id)).toEqual(['1.1.1.1', '3.3.3.3']);
  });

  it('filters by category, status, suggested assignee and actual executor', () => {
    expect(filterTasks(tasks, { ...EMPTY, categoryL1: '2' }).map((t) => t.id)).toEqual(['2.2.2.2']);
    expect(filterTasks(tasks, { ...EMPTY, status: 'completed' }).map((t) => t.id)).toEqual(['2.2.2.2']);
    expect(filterTasks(tasks, { ...EMPTY, suggestedAssigneeId: 'ali' }).map((t) => t.id)).toEqual(['1.1.1.1', '3.3.3.3']);
    expect(filterTasks(tasks, { ...EMPTY, actualExecutorId: 'ali' }).map((t) => t.id)).toEqual(['3.3.3.3']);
  });

  it('treats the no-executor filter as "not started" and combines filters with AND', () => {
    expect(filterTasks(tasks, { ...EMPTY, actualExecutorId: NO_ACTUAL_EXECUTOR }).map((t) => t.id)).toEqual(['1.1.1.1']);
    expect(
      filterTasks(tasks, { ...EMPTY, query: 'alpha', suggestedAssigneeId: 'ali', actualExecutorId: 'ali' }).map((t) => t.id),
    ).toEqual(['3.3.3.3']);
  });
});

describe('myTasks', () => {
  it('includes Actual Executor and Contributors, never Suggested Assignee alone', () => {
    const tasks = [
      makeTask({ id: 'a', actualExecutorId: 'ali' }),
      makeTask({ id: 'b', contributors: ['ali'] }),
      makeTask({ id: 'c', suggestedAssigneeId: 'ali' }),
    ];
    expect(myTasks(tasks, 'ali').map((t) => t.id)).toEqual(['a', 'b']);
    expect(myTasks(tasks, null)).toEqual([]);
  });
});

describe('reviewEligibility (A4 display mirror)', () => {
  const dep = makeTask({ id: 'dep', actualExecutorId: 'sajjad', suggestedAssigneeId: 'ali' });
  const colTask = makeTask({
    id: 'col',
    tags: ['[COL]'],
    hardDependencyIds: ['dep'],
    actualExecutorId: 'helia',
    contributors: ['tahura'],
    status: 'under_review',
  });
  const plainTask = makeTask({
    id: 'plain',
    hardDependencyIds: ['dep'],
    actualExecutorId: 'helia',
    status: 'under_review',
  });
  const all = [dep, colTask, plainTask];

  it('excludes the Actual Executor and Contributors', () => {
    expect(reviewEligibility(colTask, 'helia', all).eligible).toBe(false);
    expect(reviewEligibility(colTask, 'tahura', all).eligible).toBe(false);
  });

  it('on [COL] tasks also excludes actual authors of direct hard dependencies', () => {
    const result = reviewEligibility(colTask, 'sajjad', all);
    expect(result.eligible).toBe(false);
    expect(result.reasons.join(' ')).toContain('dep');
  });

  it('does not apply the upstream rule to non-[COL] tasks', () => {
    expect(reviewEligibility(plainTask, 'sajjad', all).eligible).toBe(true);
  });

  it('ignores Suggested Assignee (only actual execution counts)', () => {
    // Ali is only the *suggested* assignee of dep, never its actual author.
    expect(reviewEligibility(colTask, 'ali', all).eligible).toBe(true);
    expect(reviewEligibility(colTask, null, all).eligible).toBe(false);
  });
});

describe('dependencyStatus and downstream', () => {
  const depDone = makeTask({ id: 'done', status: 'completed' });
  const depOpen = makeTask({ id: 'open', status: 'in_progress' });
  const task = makeTask({
    id: 'main',
    hardDependencyIds: ['done', 'open'],
    conditionalDependencyIds: ['open'],
  });
  const all = [depDone, depOpen, task];

  it('blocks approval while a direct hard dependency is incomplete', () => {
    const status = dependencyStatus(task, all);
    expect(status.hardCompleted).toBe(1);
    expect(status.approvalBlocked).toBe(true);
    expect(status.incompleteHardIds).toEqual(['open']);
  });

  it('conditional dependencies never block approval', () => {
    const onlyConditional = makeTask({ id: 'c', hardDependencyIds: ['done'], conditionalDependencyIds: ['open'] });
    expect(dependencyStatus(onlyConditional, all).approvalBlocked).toBe(false);
  });

  it('handles tasks with no hard dependencies without needing the full task list', () => {
    const standalone = makeTask({ id: 'standalone', conditionalDependencyIds: ['open'] });
    expect(dependencyStatus(standalone, [])).toEqual({
      hardTotal: 0,
      hardCompleted: 0,
      approvalBlocked: false,
      incompleteHardIds: [],
      conditionalIds: ['open'],
    });
    const colStandalone = makeTask({ id: 'col', tags: ['[COL]'], actualExecutorId: 'ali' });
    expect(reviewEligibility(colStandalone, 'helia', []).eligible).toBe(true);
  });

  it('derives downstream from reverse hard edges', () => {
    expect(downstreamIds('done', all)).toEqual(['main']);
    expect(downstreamIds('main', all)).toEqual([]);
  });
});

describe('pendingReviewsFor', () => {
  it('returns only Under Review tasks the user may review', () => {
    const tasks = [
      makeTask({ id: 'r1', status: 'under_review', actualExecutorId: 'ali' }),
      makeTask({ id: 'r2', status: 'under_review', actualExecutorId: 'helia' }),
      makeTask({ id: 'r3', status: 'in_progress', actualExecutorId: 'sajjad' }),
    ];
    expect(pendingReviewsFor(tasks, 'sajjad').map((t) => t.id)).toEqual(['r1', 'r2']);
    expect(pendingReviewsFor(tasks, 'ali').map((t) => t.id)).toEqual(['r2']);
  });
});

describe('prebuilt task index parity', () => {
  const members: Member[] = [
    { id: 'ali', displayName: 'Ali', isOwner: false },
    { id: 'helia', displayName: 'Helia', isOwner: false },
  ];
  const tasks = [
    makeTask({ id: 't1', status: 'completed', suggestedAssigneeId: 'ali', actualExecutorId: 'ali', effort: { low: 2, mostLikely: 2, high: 2, expected: 2 } }),
    makeTask({ id: 't2', status: 'completed', suggestedAssigneeId: 'helia', actualExecutorId: 'ali', effort: { low: 3, mostLikely: 3, high: 3, expected: 3 }, tags: ['[COL]'], hardDependencyIds: ['t1'] }),
    makeTask({ id: 't3', status: 'under_review', suggestedAssigneeId: 'ali', actualExecutorId: 'helia', contributors: ['ali'], tags: ['[COL]'], hardDependencyIds: ['t1'] }),
    makeTask({ id: 't4', status: 'under_review', suggestedAssigneeId: 'helia', actualExecutorId: 'ali', hardDependencyIds: ['t3'] }),
  ];
  const index = tasksById(tasks);

  it('reviewEligibility produces identical results with and without a prebuilt index', () => {
    for (const userId of [null, 'ali', 'helia']) {
      for (const task of tasks) {
        expect(reviewEligibility(task, userId, tasks, index)).toEqual(reviewEligibility(task, userId, tasks));
      }
    }
  });

  it('dependencyStatus and pendingReviewsFor match the unindexed results', () => {
    for (const task of tasks) {
      expect(dependencyStatus(task, tasks, index)).toEqual(dependencyStatus(task, tasks));
    }
    for (const userId of [null, 'ali', 'helia']) {
      expect(pendingReviewsFor(tasks, userId, index)).toEqual(pendingReviewsFor(tasks, userId));
    }
  });

  it('single-pass dashboardStats and individualTeamProgress agree with per-status/per-member totals', () => {
    const stats = dashboardStats(tasks);
    expect(stats.total).toBe(4);
    expect(stats.completed).toBe(2);
    expect(stats.completedEffort).toBe(5);
    expect(stats.underReview).toBe(2);
    expect(stats.weightedPercent).toBeCloseTo((5 / 735.5) * 100, 6);

    const progress = new Map(individualTeamProgress(tasks, members).map((p) => [p.memberId, p]));
    // Ali: t1 (2h) + t2 (3h, suggested to Helia but completed by Ali) = 5h
    // completed of 6h owned (t3, 1h under review, stays with its suggested owner).
    // Helia retains only t4 (1h, under review) in her denominator.
    expect(progress.get('ali')!.completedEffort).toBe(5);
    expect(progress.get('ali')!.eligibleEffort).toBe(6);
    expect(progress.get('ali')!.percent).toBeCloseTo((5 / 6) * 100, 6);
    expect(progress.get('helia')!.eligibleEffort).toBe(1);
    expect(progress.get('helia')!.completedEffort).toBe(0);
    expect(progress.get('helia')!.percent).toBe(0);
  });
});

describe('approvableReviewsFor and dashboardPersonalQueues', () => {
  it('treats DEC references as informational, not an execution gate', () => {
    const done = makeTask({ id: 'done', status: 'completed' });
    const open = makeTask({ id: 'open', status: 'in_progress' });
    const tasks = [
      done, open,
      makeTask({ id: 'plain', sortOrder: 1, suggestedAssigneeId: 'sajjad' }),
      makeTask({ id: 'dec-single', sortOrder: 2, suggestedAssigneeId: 'sajjad', decRefs: ['DEC-08'], gateText: 'decision gate DEC-08' }),
      makeTask({ id: 'dec-multiple', sortOrder: 3, suggestedAssigneeId: 'sajjad', decRefs: ['DEC-01', 'DEC-08'], gateText: 'decision gate DEC-01, DEC-08', hardDependencyIds: ['done'] }),
      makeTask({ id: 'dec-incomplete-dep', sortOrder: 4, suggestedAssigneeId: 'sajjad', decRefs: ['DEC-02'], gateText: 'decision gate DEC-02', hardDependencyIds: ['open'] }),
    ];
    // Normal execution rules apply regardless of decRefs; hard dependencies still block.
    expect(dashboardPersonalQueues(tasks, 'sajjad').nextTasks.map((t) => t.id))
      .toEqual(['plain', 'dec-single', 'dec-multiple']);
  });

  it('approvableReviewsFor preserves A4 independence and adds the approval-time hard-dependency guard', () => {
    const openDep = makeTask({ id: 'open-dep', status: 'in_progress', actualExecutorId: 'helia' });
    const doneDep = makeTask({ id: 'done-dep', status: 'completed', actualExecutorId: 'helia' });
    const tasks = [
      openDep, doneDep,
      makeTask({ id: 'blocked-approval', status: 'under_review', actualExecutorId: 'helia', hardDependencyIds: ['open-dep'] }),
      makeTask({ id: 'self', status: 'under_review', actualExecutorId: 'sajjad' }),
      makeTask({ id: 'contributor', status: 'under_review', actualExecutorId: 'helia', contributors: ['sajjad'] }),
      makeTask({ id: 'ready', status: 'under_review', actualExecutorId: 'ali', hardDependencyIds: ['done-dep'] }),
    ];
    // A4 still excludes the contributor-authored task before the dependency guard runs.
    expect(pendingReviewsFor(tasks, 'sajjad').map((t) => t.id)).toEqual(['blocked-approval', 'ready']);
    expect(approvableReviewsFor(tasks, 'sajjad').map((t) => t.id)).toEqual(['ready']);
    expect(approvableReviewsFor(tasks, 'sajjad', tasksById(tasks)).map((t) => t.id)).toEqual(['ready']);
    expect(approvableReviewsFor(tasks, null)).toEqual([]);
  });

  it('separates In Progress, capped Next Tasks and approvable Reviews with index parity', () => {
    const done = makeTask({ id: 'done', sortOrder: 1, status: 'completed' });
    const tasks = [
      done,
      makeTask({ id: 'ip-1', sortOrder: 2, status: 'in_progress', actualExecutorId: 'sajjad' }),
      makeTask({ id: 'ur-1', sortOrder: 3, status: 'under_review', actualExecutorId: 'sajjad' }),
      makeTask({ id: 'blocked', sortOrder: 4, status: 'blocked', actualExecutorId: 'sajjad' }),
      makeTask({ id: 'next-1', sortOrder: 5, suggestedAssigneeId: 'sajjad', hardDependencyIds: ['done'] }),
      makeTask({ id: 'next-2', sortOrder: 6, suggestedAssigneeId: 'sajjad' }),
      makeTask({ id: 'next-3', sortOrder: 7, suggestedAssigneeId: 'sajjad' }),
      makeTask({ id: 'next-4', sortOrder: 8, suggestedAssigneeId: 'sajjad' }),
      makeTask({ id: 'other', sortOrder: 9, suggestedAssigneeId: 'ali' }),
      makeTask({ id: 'review', sortOrder: 10, status: 'under_review', actualExecutorId: 'ali' }),
    ];
    const expected = {
      inProgress: ['ip-1'],
      nextTasks: ['next-1', 'next-2', 'next-3'],
      waitingForReview: ['review'],
    };
    const actual = dashboardPersonalQueues(tasks, 'sajjad', tasksById(tasks));
    expect({
      inProgress: actual.inProgress.map((t) => t.id),
      nextTasks: actual.nextTasks.map((t) => t.id),
      waitingForReview: actual.waitingForReview.map((t) => t.id),
    }).toEqual(expected);
    expect({
      inProgressTotal: actual.inProgressTotal,
      nextTasksTotal: actual.nextTasksTotal,
      waitingForReviewTotal: actual.waitingForReviewTotal,
    }).toEqual({ inProgressTotal: 1, nextTasksTotal: 4, waitingForReviewTotal: 1 });
    expect(dashboardPersonalQueues(tasks, 'sajjad')).toEqual(dashboardPersonalQueues(tasks, 'sajjad', tasksById(tasks)));
    expect(dashboardPersonalQueues(tasks, null)).toEqual({
      inProgress: [], nextTasks: [], waitingForReview: [],
      inProgressTotal: 0, nextTasksTotal: 0, waitingForReviewTotal: 0,
    });
  });

  it('keeps dependency, DEC and contributor rules distinct in Next Tasks', () => {
    const done = makeTask({ id: 'done', sortOrder: 1, status: 'completed' });
    const open = makeTask({ id: 'open', sortOrder: 2, status: 'in_progress' });
    const tasks = [
      done, open,
      makeTask({
        id: 'ready-contributor', sortOrder: 3, suggestedAssigneeId: 'sajjad',
        contributors: ['sajjad'], hardDependencyIds: ['done'],
      }),
      makeTask({ id: 'incomplete-dep', sortOrder: 4, suggestedAssigneeId: 'sajjad', hardDependencyIds: ['open'] }),
      makeTask({ id: 'missing-dep', sortOrder: 5, suggestedAssigneeId: 'sajjad', hardDependencyIds: ['nonexistent'] }),
      makeTask({ id: 'dec-eligible', sortOrder: 6, suggestedAssigneeId: 'sajjad', decRefs: ['DEC-01'] }),
      makeTask({ id: 'conditional', sortOrder: 7, suggestedAssigneeId: 'sajjad', conditionalDependencyIds: ['open'] }),
    ];
    expect(dashboardPersonalQueues(tasks, 'sajjad').nextTasks.map((t) => t.id))
      .toEqual(['ready-contributor', 'dec-eligible', 'conditional']);
  });
});
