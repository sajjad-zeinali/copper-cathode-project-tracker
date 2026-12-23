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
  const { currentUserId, isAuthenticated, isPreview } = useSession();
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
            Tasks you started or contribute to.
            {currentMember
              ? isAuthenticated
                ? ` Signed in as ${currentMember.displayName}.`
                : ` Previewing as ${currentMember.displayName} (not signed in).`
              : isPreview
                ? ' No preview member selected.'
                : ' Signed-in member not found.'}
          </p>
        </div>
      </header>

      {!currentMember ? (
        <EmptyState
          title={isPreview ? 'No member selected for preview' : 'No member selected'}
          message={
            isPreview
              ? 'Return to the login page and choose a preview member to see their tasks.'
              : 'Sign in to see your tasks.'
          }
        />
      ) : mine.length === 0 ? (
        <>
          <EmptyState
            title="You have no tasks yet"
            message="Start any Not Started task from All Tasks — it then appears here. Being added as a contributor also adds it."
          />
          {suggestedForMe > 0 && (
            <p className="muted">
              Note: {suggestedForMe} {suggestedForMe === 1 ? 'task suggests' : 'tasks suggest'} {currentMember.displayName} as
              Suggested Assignee. Suggestions alone don’t make a task yours.
            </p>
          )}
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
