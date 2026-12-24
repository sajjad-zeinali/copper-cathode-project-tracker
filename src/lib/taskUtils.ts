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
  type TaskStatus,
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

export function dashboardStats(tasks: Task[]): DashboardStats {
  const byStatus = (status: TaskStatus) => tasks.filter((t) => t.status === status);
  const completed = byStatus('completed');
  const completedEffort = completed.reduce((sum, t) => sum + t.effort.expected, 0);
  return {
    total: tasks.length,
    completed: completed.length,
    notStarted: byStatus('not_started').length,
    inProgress: byStatus('in_progress').length,
    underReview: byStatus('under_review').length,
    blocked: byStatus('blocked').length,
    completionPercent: tasks.length === 0 ? 0 : (completed.length / tasks.length) * 100,
    weightedPercent: (completedEffort / TOTAL_EXPECTED_EFFORT_HOURS) * 100,
    completedEffort,
  };
}

/**
 * Weighted individual progress per member, from Suggested tasks.
 *
 * Numerator: Expected hours where Suggested Assignee === member,
 * Actual Executor === member and status === 'completed'.
 * Denominator: Expected hours where Suggested Assignee === member, EXCEPT
 * tasks Completed by a different Actual Executor (those leave the original
 * member's denominator and never enter their numerator; they enter the
 * executor's numerator only when also suggested to that executor).
 * Tasks not yet Completed stay in the denominator even if started/submitted
 * by someone else. Percent is null (no eligible workload) when the
 * denominator is 0 — never NaN/Infinity.
 */
export function individualTeamProgress(tasks: Task[], members: Member[]): MemberProgress[] {
  return members.map((member) => {
    let completedEffort = 0;
    let eligibleEffort = 0;
    for (const task of tasks) {
      if (task.suggestedAssigneeId !== member.id) continue;
      const completedByOther = task.status === 'completed' && task.actualExecutorId !== member.id;
      if (!completedByOther) eligibleEffort += task.effort.expected;
      if (task.status === 'completed' && task.actualExecutorId === member.id) {
        completedEffort += task.effort.expected;
      }
    }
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
export function reviewEligibility(task: Task, userId: string | null, all: Task[]): ReviewEligibility {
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
    const byId = tasksById(all);
    for (const depId of task.hardDependencyIds) {
      const dep = byId.get(depId);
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
export function pendingReviewsFor(tasks: Task[], userId: string | null): Task[] {
  return tasks.filter(
    (t) => t.status === 'under_review' && reviewEligibility(t, userId, tasks).eligible,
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
export function dependencyStatus(task: Task, all: Task[]): DependencyStatus {
  if (task.hardDependencyIds.length === 0) {
    return {
      hardTotal: 0,
      hardCompleted: 0,
      approvalBlocked: false,
      incompleteHardIds: [],
      conditionalIds: task.conditionalDependencyIds,
    };
  }
  const byId = tasksById(all);
  const incompleteHardIds = task.hardDependencyIds.filter((id) => byId.get(id)?.status !== 'completed');
  return {
    hardTotal: task.hardDependencyIds.length,
    hardCompleted: task.hardDependencyIds.length - incompleteHardIds.length,
    approvalBlocked: incompleteHardIds.length > 0,
    incompleteHardIds,
    conditionalIds: task.conditionalDependencyIds,
  };
}

/** Derived downstream (reverse hard edges). Never stored. */
export function downstreamIds(taskId: string, all: Task[]): string[] {
  return all.filter((t) => t.hardDependencyIds.includes(taskId)).map((t) => t.id);
}

export function formatHours(value: number): string {
  return Number.isInteger(value) ? `${value}` : value.toFixed(1);
}
