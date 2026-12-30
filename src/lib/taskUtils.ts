/**
 * Pure task logic: filtering, dashboard statistics, dependency status and
 * reviewer eligibility. No I/O, no React — unit-tested directly.
 *
 * Reviewer independence (approved rule A4, enforced server-side later;
 * this helper mirrors it for display/queue purposes only):
 *  - Reviewer cannot be the task's Actual Executor or any Contributor.
 *  - For [COL] tasks only, Reviewer additionally cannot be the Actual
 *    Executor or a Contributor of any direct hard dependency.
 * Eligibility uses actual runtime execution/contribution, never the
 * advisory Suggested Assignee. No chapter-wide authorship tracking.
 */
import {
  TOTAL_EXPECTED_EFFORT_HOURS,
  type DashboardStats,
  type Member,
  type MemberProgress,
  type Task,
  type TaskFilter,
} from '../types/task';

export const NO_ACTUAL_EXECUTOR = '__none__';

export function tasksById(tasks: Task[]): Map<string, Task> {
  return new Map(tasks.map((t) => [t.id, t]));
}

export function matchesQuery(task: Task, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return task.id.toLowerCase().includes(q) || task.title.toLowerCase().includes(q);
}

/** All filters AND-combined. Empty/null filter fields match everything. */
export function filterTasks(tasks: Task[], filter: TaskFilter): Task[] {
  return tasks.filter((task) => {
    if (!matchesQuery(task, filter.query)) return false;
    if (filter.categoryL1 && task.categoryL1 !== filter.categoryL1) return false;
    if (filter.status && task.status !== filter.status) return false;
    if (filter.suggestedAssigneeId && task.suggestedAssigneeId !== filter.suggestedAssigneeId) return false;
    if (filter.actualExecutorId === NO_ACTUAL_EXECUTOR) {
      if (task.actualExecutorId !== null) return false;
    } else if (filter.actualExecutorId && task.actualExecutorId !== filter.actualExecutorId) {
      return false;
    }
    return true;
  });
}

/** Single pass over tasks instead of one filter per status. */
export function dashboardStats(tasks: Task[]): DashboardStats {
  let completed = 0;
  let notStarted = 0;
  let inProgress = 0;
  let underReview = 0;
  let blocked = 0;
  let completedEffort = 0;
  for (const task of tasks) {
    switch (task.status) {
      case 'completed':
        completed += 1;
        completedEffort += task.effort.expected;
        break;
      case 'not_started':
        notStarted += 1;
        break;
      case 'in_progress':
        inProgress += 1;
        break;
      case 'under_review':
        underReview += 1;
        break;
      case 'blocked':
        blocked += 1;
        break;
    }
  }
  return {
    total: tasks.length,
    completed,
    notStarted,
    inProgress,
    underReview,
    blocked,
    completionPercent: tasks.length === 0 ? 0 : (completed / tasks.length) * 100,
    weightedPercent: (completedEffort / TOTAL_EXPECTED_EFFORT_HOURS) * 100,
    completedEffort,
  };
}

/**
 * Weighted individual progress per member: completed work is attributed to the
 * Actual Executor, not to the advisory Suggested Assignee.
 *
 * Numerator (Completed Hours): Expected hours of tasks where status ===
 * 'completed' and Actual Executor === member, regardless of Suggested Assignee.
 *
 * Denominator (Assigned Workload): Expected hours of tasks owned by this member
 * after attribution:
 *  - Not Completed: stays with the Suggested Assignee, even if started or
 *    submitted by someone else.
 *  - Completed by the Suggested Assignee: stays in that member's denominator
 *    and numerator (counted once).
 *  - Completed by a different Actual Executor who is a team member: leaves the
 *    original Suggested Assignee's denominator, enters the executor's
 *    denominator and numerator (once, never double-counted).
 *  - Completed with a missing Actual Executor (null): stays in the original
 *    Suggested Assignee's denominator and is credited to nobody's completed
 *    hours.
 *  - Completed by a non-member Actual Executor: excluded from every member's
 *    denominator and credited to nobody.
 * Zero or non-finite expected hours contribute 0; percent is null when the
 * denominator is 0 — never NaN/Infinity.
 */
export function individualTeamProgress(tasks: Task[], members: Member[]): MemberProgress[] {
  // Accumulate in one pass over tasks rather than scanning all tasks per member.
  const totals = new Map<string, { completedEffort: number; eligibleEffort: number }>();
  for (const member of members) {
    if (!totals.has(member.id)) totals.set(member.id, { completedEffort: 0, eligibleEffort: 0 });
  }
  for (const task of tasks) {
    const expected = task.effort.expected;
    const hours = Number.isFinite(expected) ? expected : 0;
    const isCompleted = task.status === 'completed';
    const executor = task.actualExecutorId;
    const executorIsMember = executor !== null && totals.has(executor);
    // One workload owner per task: a Completed task with a known executor
    // belongs to that executor (if a team member) and is excluded otherwise;
    // a task with no executor — Completed or not — stays with its Suggested
    // Assignee. No member ever receives the same task twice.
    let workloadOwner = task.suggestedAssigneeId;
    if (isCompleted && executor) {
      workloadOwner = executorIsMember ? executor : null;
    }
    if (workloadOwner) {
      const acc = totals.get(workloadOwner);
      if (acc) acc.eligibleEffort += hours;
    }
    if (isCompleted && executorIsMember) {
      totals.get(executor)!.completedEffort += hours;
    }
  }
  return members.map((member) => {
    const { completedEffort, eligibleEffort } = totals.get(member.id)!;
    const percent =
      eligibleEffort > 0
        ? Math.min(100, Math.max(0, (completedEffort / eligibleEffort) * 100))
        : null;
    return {
      memberId: member.id,
      displayName: member.displayName,
      completedEffort,
      eligibleEffort,
      percent,
    };
  });
}

/** My Tasks = Actual Executor or Contributor is the current user (never Suggested Assignee). */
export function myTasks(tasks: Task[], userId: string | null): Task[] {
  if (!userId) return [];
  return tasks.filter((t) => t.actualExecutorId === userId || t.contributors.includes(userId));
}

export interface MyTasksQueue {
  /** Suggested to the member, unstarted, all direct hard dependencies Completed. */
  readyNext: Task[];
  /** Suggested to the member, unstarted, with incomplete direct hard dependencies. */
  blockedNext: Task[];
  /** Actual Executor is the member and status is not Completed (includes Under Review and revision-required In Progress). */
  active: Task[];
  /** Actual Executor is the member and status is Completed. */
  completed: Task[];
}

const BY_WBS_ORDER = (a: Task, b: Task): number => a.sortOrder - b.sortOrder;

/**
 * Personal work queue for My Tasks, in a single pass over tasks plus sorting
 * of the four disjoint buckets. Uses the canonical WBS `sortOrder` within each
 * bucket and the existing hard-dependency semantics (conditional dependencies
 * never block; missing dependencies count as incomplete).
 *
 * Suggested Assignee is advisory and only qualifies unstarted tasks for Next
 * Tasks; Actual Executor is execution ownership and qualifies Active/Completed.
 * Contributors and reviewers never create owned tasks here.
 */
export function myTasksQueue(
  tasks: Task[],
  userId: string | null,
  byId?: Map<string, Task>,
): MyTasksQueue {
  const queue: MyTasksQueue = { readyNext: [], blockedNext: [], active: [], completed: [] };
  if (!userId) return queue;
  const index = byId ?? tasksById(tasks);
  for (const task of tasks) {
    if (task.actualExecutorId === userId) {
      if (task.status === 'completed') queue.completed.push(task);
      else queue.active.push(task);
      continue;
    }
    // Another member started (or an unknown id owns) execution: not this member's Next Task.
    if (task.actualExecutorId !== null) continue;
    if (task.suggestedAssigneeId !== userId) continue;
    // Defensive guard: review/completed always have an executor in the approved model.
    if (task.status === 'completed' || task.status === 'under_review') continue;
    const deps = dependencyStatus(task, [], index);
    if (deps.approvalBlocked) queue.blockedNext.push(task);
    else queue.readyNext.push(task);
  }
  queue.readyNext.sort(BY_WBS_ORDER);
  queue.blockedNext.sort(BY_WBS_ORDER);
  queue.active.sort(BY_WBS_ORDER);
  queue.completed.sort(BY_WBS_ORDER);
  return queue;
}

export function isColTask(task: Task): boolean {
  return task.tags.includes('[COL]');
}

export interface ReviewEligibility {
  eligible: boolean;
  /** Plain-language reasons when not eligible (display only; server enforces). */
  reasons: string[];
}

/**
 * Mirrors approved rule A4 for UI display. The real enforcement point is the
 * backend review RPC in a later phase; frontend checks are not a security
 * boundary.
 */
export function reviewEligibility(
  task: Task,
  userId: string | null,
  all: Task[],
  byId?: Map<string, Task>,
): ReviewEligibility {
  const reasons: string[] = [];
  if (!userId) {
    return { eligible: false, reasons: ['Sign-in is not connected in this local preview.'] };
  }
  if (task.actualExecutorId === userId) {
    reasons.push('You are the Actual Executor of this task.');
  }
  if (task.contributors.includes(userId)) {
    reasons.push('You are a Contributor to this task.');
  }
  if (isColTask(task) && task.hardDependencyIds.length > 0) {
    const index = byId ?? tasksById(all);
    for (const depId of task.hardDependencyIds) {
      const dep = index.get(depId);
      if (!dep) continue;
      if (dep.actualExecutorId === userId || dep.contributors.includes(userId)) {
        reasons.push(`For this [COL] task, you executed or contributed to direct hard dependency ${depId}.`);
        break;
      }
    }
  }
  return { eligible: reasons.length === 0, reasons };
}

/** Tasks Under Review that the current user may review (A4-mirrored display rule). */
export function pendingReviewsFor(
  tasks: Task[],
  userId: string | null,
  byId?: Map<string, Task>,
): Task[] {
  const index = byId ?? tasksById(tasks);
  return tasks.filter(
    (t) => t.status === 'under_review' && reviewEligibility(t, userId, tasks, index).eligible,
  );
}

/**
 * Tasks the current user can actually approve right now: canonical A4 reviewer
 * eligibility plus the existing approval-time hard-dependency requirement
 * (`review_task` rejects approval while any direct hard dependency is not
 * Completed). Composes `pendingReviewsFor` and `dependencyStatus` without
 * altering either rule or the Reviews page's broader submitted queue.
 */
export function approvableReviewsFor(
  tasks: Task[],
  userId: string | null,
  byId?: Map<string, Task>,
): Task[] {
  const index = byId ?? tasksById(tasks);
  return pendingReviewsFor(tasks, userId, index).filter(
    (t) => !dependencyStatus(t, tasks, index).approvalBlocked,
  );
}

export interface DependencyStatus {
  hardTotal: number;
  hardCompleted: number;
  /** True when approval must wait (direct hard deps incomplete). */
  approvalBlocked: boolean;
  incompleteHardIds: string[];
  conditionalIds: string[];
}

/** Hard deps warn at Start/Submit but hard-block Approve until Completed. Conditional deps never block. */
export function dependencyStatus(
  task: Task,
  all: Task[],
  byId?: Map<string, Task>,
): DependencyStatus {
  if (task.hardDependencyIds.length === 0) {
    return {
      hardTotal: 0,
      hardCompleted: 0,
      approvalBlocked: false,
      incompleteHardIds: [],
      conditionalIds: task.conditionalDependencyIds,
    };
  }
  const index = byId ?? tasksById(all);
  const incompleteHardIds = task.hardDependencyIds.filter((id) => index.get(id)?.status !== 'completed');
  return {
    hardTotal: task.hardDependencyIds.length,
    hardCompleted: task.hardDependencyIds.length - incompleteHardIds.length,
    approvalBlocked: incompleteHardIds.length > 0,
    incompleteHardIds,
    conditionalIds: task.conditionalDependencyIds,
  };
}

/**
 * Conservative DEC gate check for Next Tasks. `decRefs` (extracted from
 * `gate_text`) marks a task as gated by one or more DEC decisions. The Project
 * Decisions Register records agreed decisions, but has no structured field
 * stating whether a specific task's gate is satisfied, deferred, blocked or not
 * applicable; a row's existence, title or description is therefore NOT proof
 * of execution eligibility and is deliberately not consulted here.
 *
 * Fail closed: any DEC-referenced task is excluded from Next Tasks until an
 * explicit, reliable gate-satisfaction outcome exists. Ungated tasks are
 * unrestricted, and DEC-gated tasks remain visible in All Tasks and other
 * project views. Conditional dependencies are non-blocking under the approved
 * workflow rules.
 */
export function decGatesPermitExecution(task: Task): boolean {
  return task.decRefs.length === 0;
}

export interface DashboardPersonalQueues {
  /** Actual Executor is the member and status is exactly In Progress (canonical WBS order). */
  inProgress: Task[];
  /** Best 3 genuinely executable Next Tasks for the member (canonical WBS order). */
  nextTasks: Task[];
  /** Under Review tasks the member can actually approve (A4 + approval-time deps). */
  waitingForReview: Task[];
}

/**
 * Dashboard personal work queues. Composes the canonical `myTasksQueue`,
 * `dependencyStatus`, `decGatesPermitExecution` and `approvableReviewsFor`
 * selectors — no parallel readiness or reviewer-eligibility logic.
 *
 * In Progress never includes Under Review, Blocked, Not Started or Completed
 * work. Next Tasks draws only from `myTasksQueue.readyNext` (Suggested
 * Assignee is the member, Actual Executor is null, every hard dependency is
 * Completed), additionally requiring status Not Started, no DEC gate
 * references (fail closed) and a 3-task cap. Contributor authorship is an A4
 * reviewer-independence restriction only, never an execution restriction, so
 * it does not exclude a member from Next Tasks; A4 rules remain intact in
 * `reviewEligibility`, `pendingReviewsFor` and `approvableReviewsFor`.
 */
export function dashboardPersonalQueues(
  tasks: Task[],
  userId: string | null,
  byId?: Map<string, Task>,
): DashboardPersonalQueues {
  if (!userId) return { inProgress: [], nextTasks: [], waitingForReview: [] };
  const index = byId ?? tasksById(tasks);
  const queue = myTasksQueue(tasks, userId, index);
  return {
    inProgress: queue.active.filter((t) => t.status === 'in_progress').slice(0, 5),
    nextTasks: queue.readyNext
      .filter(
        (t) =>
          t.status === 'not_started' &&
          t.actualExecutorId === null &&
          !dependencyStatus(t, tasks, index).approvalBlocked &&
          decGatesPermitExecution(t),
      )
      .slice(0, 3),
    waitingForReview: approvableReviewsFor(tasks, userId, index),
  };
}

/** Derived downstream (reverse hard edges). Never stored. */
export function downstreamIds(taskId: string, all: Task[]): string[] {
  return all.filter((t) => t.hardDependencyIds.includes(taskId)).map((t) => t.id);
}

export function formatHours(value: number): string {
  return Number.isInteger(value) ? `${value}` : value.toFixed(1);
}
