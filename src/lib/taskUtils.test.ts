import { describe, expect, it } from 'vitest';
import {
  NO_ACTUAL_EXECUTOR,
  dashboardStats,
  dependencyStatus,
  downstreamIds,
  filterTasks,
  myTasks,
  pendingReviewsFor,
  reviewEligibility,
} from './taskUtils';
import type { Task, TaskFilter } from '../types/task';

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
