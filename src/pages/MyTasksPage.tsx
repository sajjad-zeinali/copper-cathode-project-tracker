import { useMemo } from 'react';
import { FilterBar, EMPTY_TASK_FILTER } from '../components/FilterBar';
import { TaskRow } from '../components/TaskRow';
import { EmptyState } from '../components/ui';
import { useSession } from '../context/SessionContext';
import { filterTasks, myTasks } from '../lib/taskUtils';
import type { Member, Task, TaskFilter } from '../types/task';
import { useState } from 'react';

/**
 * My Tasks = tasks where the current user is Actual Executor or a Contributor.
 * Suggested Assignee never qualifies a task as “mine” (advisory only).
 */
export function MyTasksPage({ tasks, members }: { tasks: Task[]; members: Member[] }) {
  const { currentUserId } = useSession();
  const [filter, setFilter] = useState<TaskFilter>(EMPTY_TASK_FILTER);
  const membersById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const currentMember = members.find((m) => m.id === currentUserId) ?? null;
  const mine = useMemo(() => myTasks(tasks, currentUserId), [tasks, currentUserId]);
  const visible = useMemo(() => filterTasks(mine, filter), [mine, filter]);
  const suggestedForMe = currentUserId
    ? tasks.filter((t) => t.suggestedAssigneeId === currentUserId).length
    : 0;

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>My Tasks</h1>
          <p className="page-subtitle">
            Tasks where you are the Actual Executor or a Contributor.
            {currentMember ? ` Previewing as ${currentMember.displayName} (not signed in).` : ' No preview member selected.'}
          </p>
        </div>
      </header>

      {!currentMember ? (
        <EmptyState
          title="No member selected for preview"
          message="My Tasks is scoped to Actual Executor / Contributor. Return to the login page and choose a preview member — or, in the backend phase, sign in. Suggested Assignee does not scope this list."
        />
      ) : mine.length === 0 ? (
        <>
          <EmptyState
            title="You have no executed tasks yet"
            message="No task records you as Actual Executor or Contributor. That is the truthful zero-state: starting a task (backend phase) is what records the executor. Any member may start any Not Started task."
          />
          <p className="muted">
            For reference only: {suggestedForMe} tasks name {currentMember.displayName} as Suggested
            Assignee. That suggestion is advisory and does not make them your tasks.
          </p>
        </>
      ) : (
        <>
          <FilterBar filter={filter} onChange={setFilter} tasks={tasks} members={members} />
          {visible.length === 0 ? (
            <EmptyState title="No tasks match these filters" message="Try different search or filter values." />
          ) : (
            <ul className="task-list">
              {visible.map((t) => (
                <TaskRow key={t.id} task={t} members={membersById} allTasks={tasks} showDependencyStatus />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
