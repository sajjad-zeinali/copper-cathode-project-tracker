import { useMemo, useState } from 'react';
import { FilterBar, EMPTY_TASK_FILTER } from '../components/FilterBar';
import { TaskRow } from '../components/TaskRow';
import { EmptyState } from '../components/ui';
import { useSession } from '../context/SessionContext';
import { filterTasks, pendingReviewsFor, reviewEligibility } from '../lib/taskUtils';
import type { Member, Task, TaskFilter } from '../types/task';

/**
 * Reviews queue. There is no reviewer assignment: any eligible member may
 * review. Eligibility mirrors approved rule A4 for display — the task's
 * Actual Executor/Contributors can never review it, and on [COL] tasks
 * neither can the Actual Executor/Contributors of a direct hard dependency.
 * Real enforcement is server-side in the review RPC (later phase).
 */
export function ReviewsPage({ tasks, members }: { tasks: Task[]; members: Member[] }) {
  const { currentUserId, isPreview } = useSession();
  const [filter, setFilter] = useState<TaskFilter>(EMPTY_TASK_FILTER);
  const membersById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const currentMember = members.find((m) => m.id === currentUserId) ?? null;

  const waiting = useMemo(() => tasks.filter((t) => t.status === 'under_review'), [tasks]);
  const pendingMine = useMemo(() => pendingReviewsFor(tasks, currentUserId), [tasks, currentUserId]);
  const visibleWaiting = useMemo(() => filterTasks(waiting, filter), [waiting, filter]);
  const visibleMine = useMemo(() => filterTasks(pendingMine, filter), [pendingMine, filter]);

  const eligibilityNote = (task: Task) => {
    const { eligible, reasons } = reviewEligibility(task, currentUserId, tasks);
    if (!currentMember) {
      return isPreview
        ? 'Select a preview member to evaluate reviewer eligibility.'
        : 'Your reviewer eligibility could not be evaluated.';
    }
    return eligible
      ? `${currentMember.displayName} is eligible to review this task (display check; the server re-checks).`
      : `Not eligible for ${currentMember.displayName}: ${reasons.join(' ')}`;
  };

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Reviews</h1>
          <p className="page-subtitle">
            Tasks Under Review. Any eligible member may review — there is no reviewer
            assignment. Approval additionally requires every direct hard dependency
            to be Completed; conditional dependencies never block.
          </p>
        </div>
      </header>

      <FilterBar filter={filter} onChange={setFilter} tasks={tasks} members={members} />

      <section aria-labelledby="pending-heading">
        <h2 id="pending-heading">
          Pending your review{currentMember ? ` (${currentMember.displayName})` : ''}
          <span className="count-pill">{visibleMine.length}</span>
        </h2>
        {visibleMine.length === 0 ? (
          <EmptyState
            title="Nothing pending your review"
            message={
              waiting.length === 0
                ? 'No tasks are Under Review yet. The queue fills when executors submit work.'
                : isPreview
                  ? 'Tasks are waiting, but none are eligible for the preview member under reviewer independence.'
                  : 'Tasks are waiting, but none are eligible for you under reviewer independence.'
            }
          />
        ) : (
          <ul className="task-list">
            {visibleMine.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                members={membersById}
                allTasks={tasks}
                showDependencyStatus
                footer={<p className="muted small">{eligibilityNote(t)}</p>}
              />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="waiting-heading">
        <h2 id="waiting-heading">
          All tasks waiting for review
          <span className="count-pill">{visibleWaiting.length}</span>
        </h2>
        {visibleWaiting.length === 0 ? (
          <EmptyState
            title="Review queue is empty"
            message="Nothing is waiting for review yet."
          />
        ) : (
          <ul className="task-list">
            {visibleWaiting.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                members={membersById}
                allTasks={tasks}
                showDependencyStatus
                footer={<p className="muted small">{eligibilityNote(t)}</p>}
              />
            ))}
          </ul>
        )}
      </section>

      <p className="muted small">
        Reviewer independence (A4): reviewer ≠ Actual Executor and ≠ Contributors;
        on [COL] tasks, also ≠ Actual Executor/Contributors of direct hard dependencies.
        Suggested Assignee never affects eligibility. Enforcement is server-side.
      </p>
    </div>
  );
}
