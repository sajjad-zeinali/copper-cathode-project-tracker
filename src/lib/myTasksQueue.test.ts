import { describe, expect, it } from 'vitest';
import { dependencyStatus, myTasksQueue, tasksById } from './taskUtils';
import type { Task } from '../types/task';

const ME = 'ali';
const OTHER = 'helia';
const THIRD = 'sajjad';

/** Mirrors the production Task shape, including canonical WBS sortOrder. */
function makeTask(overrides: Partial<Task> & { id: string; sortOrder: number }): Task {
  return {
    title: `WBS task ${overrides.id}`,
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
    parentId: overrides.id.split('.').slice(0, -1).join('.'),
    categoryL1: overrides.id.split('.')[0],
    categoryLabel: 'Synthetic',
    effort: { low: 1, mostLikely: 1, high: 1, expected: 1 },
    effortProvisional: false,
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

function queueIds(tasks: Task[], userId: string | null = ME) {
  const q = myTasksQueue(tasks, userId);
  return {
    readyNext: q.readyNext.map((t) => t.id),
    blockedNext: q.blockedNext.map((t) => t.id),
    active: q.active.map((t) => t.id),
    completed: q.completed.map((t) => t.id),
    all: [...q.readyNext, ...q.blockedNext, ...q.active, ...q.completed].map((t) => t.id),
  };
}

describe('myTasksQueue — personal work queue business rules', () => {
  it('1. puts a task suggested to me, not started by anyone, in Ready Next Tasks', () => {
    const tasks = [makeTask({ id: '1.1.1.1', sortOrder: 3, suggestedAssigneeId: ME })];
    expect(queueIds(tasks)).toEqual({
      readyNext: ['1.1.1.1'], blockedNext: [], active: [], completed: [], all: ['1.1.1.1'],
    });
  });

  it('2. places ready tasks before blocked tasks', () => {
    const dep = makeTask({ id: '1.1.1.1', sortOrder: 3, status: 'completed' });
    const tasks = [
      makeTask({ id: '1.1.2.1', sortOrder: 6, suggestedAssigneeId: ME, hardDependencyIds: ['1.1.1.1'] }),
      makeTask({ id: '1.1.1.2', sortOrder: 4, suggestedAssigneeId: ME }),
      dep,
    ];
    const q = myTasksQueue(tasks, ME);
    expect([...q.readyNext, ...q.blockedNext].map((t) => t.id)).toEqual(['1.1.1.2', '1.1.2.1']);
  });

  it('3. keeps blocked tasks visible with the exact blocking information', () => {
    const missing = makeTask({ id: '1.1.1.9', sortOrder: 4, status: 'in_progress' });
    const task = makeTask({
      id: '1.1.2.1', sortOrder: 6, suggestedAssigneeId: ME,
      hardDependencyIds: ['1.1.1.9'], conditionalDependencyIds: ['1.1.1.8'],
    });
    const tasks = [missing, task];
    const q = myTasksQueue(tasks, ME);
    expect(q.blockedNext.map((t) => t.id)).toEqual(['1.1.2.1']);
    expect(q.readyNext).toEqual([]);
    const deps = dependencyStatus(task, tasks, tasksById(tasks));
    expect(deps.approvalBlocked).toBe(true);
    expect(deps.incompleteHardIds).toEqual(['1.1.1.9']);
    expect(deps.conditionalIds).toEqual(['1.1.1.8']);
  });

  it('4. removes a task suggested to me but started by another member from Next Tasks', () => {
    const tasks = [
      makeTask({ id: '1.1.1.1', sortOrder: 3, suggestedAssigneeId: ME, actualExecutorId: OTHER, status: 'in_progress' }),
      makeTask({ id: '1.1.1.2', sortOrder: 4, suggestedAssigneeId: ME, actualExecutorId: OTHER, status: 'under_review' }),
    ];
    expect(queueIds(tasks).all).toEqual([]);
  });

  it('5. puts a task I started in Active (In Progress)', () => {
    const tasks = [makeTask({
      id: '1.1.1.1', sortOrder: 3, suggestedAssigneeId: OTHER,
      actualExecutorId: ME, status: 'in_progress',
    })];
    expect(queueIds(tasks)).toEqual({
      readyNext: [], blockedNext: [], active: ['1.1.1.1'], completed: [], all: ['1.1.1.1'],
    });
  });

  it('6. keeps a task I submitted for review in Active, never in Completed', () => {
    const tasks = [makeTask({
      id: '1.1.1.1', sortOrder: 3, suggestedAssigneeId: ME,
      actualExecutorId: ME, status: 'under_review', reviewerId: OTHER,
    })];
    expect(queueIds(tasks).active).toEqual(['1.1.1.1']);
    expect(queueIds(tasks).completed).toEqual([]);
  });

  it('7. keeps a revision-required task (rejected review returns to In Progress) in Active', () => {
    // In the approved status model there is no separate 'revision_required'
    // status: review_task(decision='rejected') sets status back to 'in_progress'
    // while retaining actual_executor_id.
    const tasks = [makeTask({
      id: '1.1.1.1', sortOrder: 3, suggestedAssigneeId: ME,
      actualExecutorId: ME, status: 'in_progress', reviewerId: OTHER,
    })];
    expect(queueIds(tasks).active).toEqual(['1.1.1.1']);
    expect(queueIds(tasks).completed).toEqual([]);
  });

  it('8. puts a Completed task executed by me in Completed', () => {
    const tasks = [makeTask({
      id: '1.1.1.1', sortOrder: 3, suggestedAssigneeId: OTHER,
      actualExecutorId: ME, status: 'completed', reviewerId: THIRD,
    })];
    expect(queueIds(tasks).completed).toEqual(['1.1.1.1']);
    expect(queueIds(tasks).active).toEqual([]);
  });

  it('9. excludes a task suggested to me but completed by another executor', () => {
    const tasks = [makeTask({
      id: '1.1.1.1', sortOrder: 3, suggestedAssigneeId: ME,
      actualExecutorId: OTHER, status: 'completed',
    })];
    expect(queueIds(tasks).all).toEqual([]);
  });

  it('10. excludes reviewer-only tasks (including eligible pending reviews)', () => {
    const tasks = [
      makeTask({
        id: '1.1.1.1', sortOrder: 3, suggestedAssigneeId: OTHER,
        actualExecutorId: THIRD, status: 'under_review', reviewerId: ME,
      }),
      makeTask({
        id: '1.1.1.2', sortOrder: 4, suggestedAssigneeId: OTHER,
        actualExecutorId: OTHER, status: 'under_review',
      }),
    ];
    expect(queueIds(tasks).all).toEqual([]);
  });

  it('11. excludes contributor-only tasks from owned sections', () => {
    const tasks = [
      makeTask({
        id: '1.1.1.1', sortOrder: 3, suggestedAssigneeId: OTHER,
        actualExecutorId: THIRD, status: 'in_progress', contributors: [ME],
      }),
      makeTask({
        id: '1.1.1.2', sortOrder: 4, suggestedAssigneeId: OTHER,
        actualExecutorId: null, status: 'not_started', contributors: [ME],
      }),
    ];
    expect(queueIds(tasks).all).toEqual([]);
  });

  it('12. returns four empty buckets when there is no eligible suggested workload', () => {
    expect(queueIds([])).toEqual({ readyNext: [], blockedNext: [], active: [], completed: [], all: [] });
    const tasks = [makeTask({ id: '1.1.1.1', sortOrder: 3, suggestedAssigneeId: OTHER })];
    expect(queueIds(tasks).all).toEqual([]);
  });

  it('13. preserves canonical WBS order within ready and blocked groups regardless of input order', () => {
    const done = makeTask({ id: '1.1.1.1', sortOrder: 3, status: 'completed' });
    const tasks = [
      makeTask({ id: '2.2.2.2', sortOrder: 22, suggestedAssigneeId: ME, hardDependencyIds: ['future'] }),
      makeTask({ id: '1.2.1.1', sortOrder: 9, suggestedAssigneeId: ME }),
      makeTask({ id: '1.1.2.1', sortOrder: 6, suggestedAssigneeId: ME, hardDependencyIds: ['1.1.1.1'] }),
      makeTask({ id: '2.1.1.1', sortOrder: 15, suggestedAssigneeId: ME, hardDependencyIds: ['future'] }),
      makeTask({ id: '1.1.1.2', sortOrder: 4, suggestedAssigneeId: ME }),
      done,
    ];
    const q = myTasksQueue(tasks, ME);
    expect(q.readyNext.map((t) => t.id)).toEqual(['1.1.1.2', '1.1.2.1', '1.2.1.1']);
    expect(q.blockedNext.map((t) => t.id)).toEqual(['2.1.1.1', '2.2.2.2']);
  });

  it('14. never places a task in multiple sections simultaneously', () => {
    const tasks = [
      makeTask({ id: 'a', sortOrder: 1, suggestedAssigneeId: ME }),
      makeTask({ id: 'b', sortOrder: 2, suggestedAssigneeId: ME, hardDependencyIds: ['missing'] }),
      makeTask({ id: 'c', sortOrder: 3, suggestedAssigneeId: ME, actualExecutorId: ME, status: 'in_progress' }),
      makeTask({ id: 'd', sortOrder: 4, suggestedAssigneeId: ME, actualExecutorId: ME, status: 'under_review' }),
      makeTask({ id: 'e', sortOrder: 5, suggestedAssigneeId: OTHER, actualExecutorId: ME, status: 'completed' }),
      makeTask({ id: 'f', sortOrder: 6, suggestedAssigneeId: ME, actualExecutorId: OTHER, status: 'completed' }),
      makeTask({ id: 'g', sortOrder: 7, suggestedAssigneeId: OTHER, actualExecutorId: OTHER, status: 'under_review', contributors: [ME] }),
    ];
    const ids = queueIds(tasks).all;
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  describe('edge cases', () => {
    it('handles null and unknown member references without leaking other members\' work', () => {
      const tasks = [
        makeTask({ id: 'a', sortOrder: 1, suggestedAssigneeId: 'ghost' }),
        makeTask({ id: 'b', sortOrder: 2, suggestedAssigneeId: ME, actualExecutorId: 'ghost' }),
        makeTask({ id: 'c', sortOrder: 3, suggestedAssigneeId: ME }),
      ];
      expect(queueIds(tasks, null).all).toEqual([]);
      expect(queueIds(tasks, 'unknown-member').all).toEqual([]);
      expect(queueIds(tasks).readyNext).toEqual(['c']);
    });

    it('treats a missing hard dependency as blocking and ignores conditional dependencies', () => {
      const done = makeTask({ id: '1.1.1.1', sortOrder: 1, status: 'completed' });
      const open = makeTask({ id: '1.1.1.2', sortOrder: 2, status: 'in_progress' });
      const tasks = [
        done, open,
        makeTask({
          id: '1.1.2.1', sortOrder: 3, suggestedAssigneeId: ME,
          hardDependencyIds: ['1.1.1.1', 'missing.dep'],
          conditionalDependencyIds: ['1.1.1.2'],
        }),
        makeTask({
          id: '1.1.2.2', sortOrder: 4, suggestedAssigneeId: ME,
          hardDependencyIds: ['1.1.1.1'], conditionalDependencyIds: ['1.1.1.2', 'missing.dep'],
        }),
      ];
      const q = myTasksQueue(tasks, ME);
      expect(q.readyNext.map((t) => t.id)).toEqual(['1.1.2.2']);
      expect(q.blockedNext.map((t) => t.id)).toEqual(['1.1.2.1']);
      expect(dependencyStatus(q.blockedNext[0], tasks, tasksById(tasks)).incompleteHardIds).toEqual(['missing.dep']);
    });

    it('accepts a prebuilt task index with identical results', () => {
      const tasks = [
        makeTask({ id: 'a', sortOrder: 1, suggestedAssigneeId: ME }),
        makeTask({ id: 'b', sortOrder: 2, suggestedAssigneeId: ME, hardDependencyIds: ['a'] }),
        makeTask({ id: 'c', sortOrder: 3, suggestedAssigneeId: ME, actualExecutorId: ME, status: 'completed' }),
      ];
      expect(myTasksQueue(tasks, ME, tasksById(tasks))).toEqual(myTasksQueue(tasks, ME));
    });

    it('recategorizes tasks after status changes on data refresh', () => {
      const base = makeTask({ id: '1.1.1.1', sortOrder: 3, suggestedAssigneeId: ME });
      const first = myTasksQueue([base], ME);
      expect(first.readyNext.map((t) => t.id)).toEqual(['1.1.1.1']);

      const started = { ...base, actualExecutorId: ME, status: 'in_progress' as const };
      expect(myTasksQueue([started], ME).active.map((t) => t.id)).toEqual(['1.1.1.1']);

      const submitted = { ...started, status: 'under_review' as const };
      expect(myTasksQueue([submitted], ME).active.map((t) => t.id)).toEqual(['1.1.1.1']);

      const rejected = { ...started }; // rejected review returns to In Progress
      expect(myTasksQueue([rejected], ME).active.map((t) => t.id)).toEqual(['1.1.1.1']);

      const completed = { ...started, status: 'completed' as const };
      expect(myTasksQueue([completed], ME).completed.map((t) => t.id)).toEqual(['1.1.1.1']);
      expect(myTasksQueue([completed], ME).active).toEqual([]);
    });

    it('keeps blocked active tasks (with blockedReason) in Active rather than Next Tasks', () => {
      const tasks = [makeTask({
        id: '1.1.1.1', sortOrder: 3, suggestedAssigneeId: ME,
        actualExecutorId: ME, status: 'blocked', blockedReason: 'Waiting for source data',
      })];
      expect(queueIds(tasks).active).toEqual(['1.1.1.1']);
      expect(queueIds(tasks).readyNext).toEqual([]);
      expect(queueIds(tasks).blockedNext).toEqual([]);
    });
  });
});
