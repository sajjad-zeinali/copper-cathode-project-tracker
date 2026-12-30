import { useMemo, useState } from 'react';
import { FilterBar, EMPTY_TASK_FILTER } from '../components/FilterBar';
import { TaskRow } from '../components/TaskRow';
import { EmptyState } from '../components/ui';
import { useSession } from '../context/SessionContext';
import {
  approvableReviewsFor,
  dependencyStatus,
  filterTasks,
  pendingReviewsFor,
  reviewEligibility,
  tasksById,
} from '../lib/taskUtils';
import type { Member, Task, TaskFilter } from '../types/task';

/**
 * Reviews queue. There is no reviewer assignment: any eligible member may
 * review. Eligibility mirrors approved rule A4 for display — the task's
 * Actual Executor/Contributors can never review it, and on [COL] tasks
 * neither can the Actual Executor/Contributors of a direct hard dependency.
 * Real enforcement is server-side in the review RPC.
 */
export function ReviewsPage({ tasks, members }: { tasks: Task[]; members: Member[] }) {
  const { currentUserId, isPreview } = useSession();
  const [filter, setFilter] = useState<TaskFilter>(EMPTY_TASK_FILTER);
  const membersById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const tasksByIdMap = useMemo(() => tasksById(tasks), [tasks]);
  const currentMember = members.find((m) => m.id === currentUserId) ?? null;

  const waiting = useMemo(() => tasks.filter((t) => t.status === 'under_review'), [tasks]);
  const pendingMine = useMemo(
    () => pendingReviewsFor(tasks, currentUserId, tasksByIdMap),
    [tasks, currentUserId, tasksByIdMap],
  );
  // "Eligible to review" is A4 independence only; "Eligible to approve" also
  // requires all direct hard dependencies to be Completed (A3).
  const approvableMine = useMemo(
    () => approvableReviewsFor(tasks, currentUserId, tasksByIdMap),
    [tasks, currentUserId, tasksByIdMap],
  );
  const approvableIds = useMemo(() => new Set(approvableMine.map((t) => t.id)), [approvableMine]);
  const visibleWaiting = useMemo(() => filterTasks(waiting, filter), [waiting, filter]);

  const reviewInfo = (task: Task): { eligible: boolean; approvable: boolean; note: string | null } => {
    const { eligible, reasons } = reviewEligibility(task, currentUserId, tasks, tasksByIdMap);
    if (!eligible) {
      const note = !currentMember
        ? isPreview
          ? 'Select a preview member to check eligibility.'
          : 'Eligibility could not be checked.'
        : `You can’t review this task: ${reasons.join(' ')}`;
      return { eligible: false, approvable: false, note };
    }
    const blocked = dependencyStatus(task, tasks, tasksByIdMap).approvalBlocked;
    return {
      eligible: true,
      approvable: approvableIds.has(task.id),
      note: blocked ? 'Approval waits until all direct hard dependencies are Completed.' : null,
    };
  };

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Reviews</h1>
          <p className="page-subtitle">
            {waiting.length} submitted
            {currentMember
              ? ` · ${pendingMine.length} eligible for you to review · ${approvableMine.length} eligible to approve`
              : ''}.
            Eligible to review means A4 independence; approval also requires all hard dependencies to be completed (A3).
          </p>
        </div>
      </header>

      <FilterBar filter={filter} onChange={setFilter} tasks={tasks} members={members} />

      <section aria-labelledby="waiting-heading">
        <div className="results-header">
          <h2 id="waiting-heading">
            Waiting for review
            <span className="count-pill">{visibleWaiting.length}</span>
          </h2>
        </div>
        {waiting.length === 0 ? (
          <EmptyState
            title="Nothing waiting for review"
            message="Submitted tasks will appear here."
          />
        ) : visibleWaiting.length === 0 ? (
          <EmptyState title="No tasks match these filters" message="Try different search or filter values." />
        ) : (
          <ul className="task-list">
            {visibleWaiting.map((t) => {
              const { eligible, approvable, note } = reviewInfo(t);
              return (
                <TaskRow
                  key={t.id}
                  task={t}
                  members={membersById}
                  allTasks={tasks}
                  tasksById={tasksByIdMap}
                  showDependencyStatus
                  footer={(
                    <div className="review-footer">
                      {currentMember && (
                        <span className={`review-chip ${
                          !eligible
                            ? 'review-chip-ineligible'
                            : approvable
                              ? 'review-chip-eligible'
                              : 'review-chip-approval-blocked'
                        }`}>
                          {!eligible
                            ? 'Not eligible'
                            : approvable
                              ? 'Eligible to approve'
                              : 'Eligible to review — approval blocked'}
                        </span>
                      )}
                      {note && <p className="muted small">{note}</p>}
                    </div>
                  )}
                />
              );
            })}
          </ul>
        )}
      </section>

      <p className="muted small">
        You can’t review a task you executed or contributed to — on collaborative
        ([COL]) tasks, that also applies to hard dependencies’ executors and
        contributors.
      </p>
    </div>
  );
}
