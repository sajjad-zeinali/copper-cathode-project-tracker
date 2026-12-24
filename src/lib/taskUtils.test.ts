import { describe, expect, it } from 'vitest';
import {
  NO_ACTUAL_EXECUTOR,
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

  it('case 2+6: a task suggested to A completed by B leaves A denominator, enters neither numerator', () => {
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
    expect(helia.completedEffort).toBe(0);
    expect(helia.eligibleEffort).toBeCloseTo(40, 6);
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

  it('percent is 100 (never above) when every eligible task was completed by its suggested member', () => {
    const progress = byId([
      task('a', 60, { suggestedAssigneeId: 'sajjad', actualExecutorId: 'sajjad', status: 'completed' }),
      task('b', 40, { suggestedAssigneeId: 'sajjad', actualExecutorId: 'sajjad', status: 'completed' }),
      task('c', 25, { suggestedAssigneeId: 'sajjad', actualExecutorId: 'ali', status: 'completed' }),
    ]);
    const sajjad = progress.get('sajjad')!;
    expect(sajjad.percent).toBe(100);
    expect(sajjad.percent!).toBeLessThanOrEqual(100);
    // The task Ali completed was not suggested to Ali: no numerator credit for Ali.
    expect(progress.get('ali')!.completedEffort).toBe(0);
    expect(progress.get('ali')!.percent).toBeNull();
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
    // Ali: 2h completed of 3h suggested (t1 + under_review t3); t2 suggested
    // to Helia but completed by Ali leaves Helia's denominator and credits nobody.
    // Helia retains only t4 (1h, under review) in her denominator.
    expect(progress.get('ali')!.completedEffort).toBe(2);
    expect(progress.get('ali')!.eligibleEffort).toBe(3);
    expect(progress.get('ali')!.percent).toBeCloseTo((2 / 3) * 100, 6);
    expect(progress.get('helia')!.eligibleEffort).toBe(1);
    expect(progress.get('helia')!.completedEffort).toBe(0);
    expect(progress.get('helia')!.percent).toBe(0);
  });
});
