import { useMemo, useState } from 'react';
import { FilterBar, EMPTY_TASK_FILTER } from '../components/FilterBar';
import { TaskRow } from '../components/TaskRow';
import { EmptyState } from '../components/ui';
import { useSession } from '../context/SessionContext';
import { filterTasks, myTasks, tasksById } from '../lib/taskUtils';
import type { Member, Task, TaskFilter } from '../types/task';

/**
 * My Tasks = tasks where the current user is Actual Executor or a Contributor.
 * Suggested Assignee never qualifies a task as “mine” (advisory only).
 */
export function MyTasksPage({ tasks, members }: { tasks: Task[]; members: Member[] }) {
  const { currentUserId, isPreview } = useSession();
  const [filter, setFilter] = useState<TaskFilter>(EMPTY_TASK_FILTER);
  const membersById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const tasksByIdMap = useMemo(() => tasksById(tasks), [tasks]);
  const currentMember = useMemo(
    () => members.find((m) => m.id === currentUserId) ?? null,
    [members, currentUserId],
  );
  const mine = useMemo(() => myTasks(tasks, currentUserId), [tasks, currentUserId]);
  const visible = useMemo(() => filterTasks(mine, filter), [mine, filter]);
  const suggestedForMe = useMemo(
    () => (currentUserId ? tasks.filter((t) => t.suggestedAssigneeId === currentUserId).length : 0),
    [tasks, currentUserId],
  );

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>My Tasks</h1>
          <p className="page-subtitle">Tasks you started or contribute to.</p>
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
          <div className="results-header">
            <h2>{visible.length} {visible.length === 1 ? 'task' : 'tasks'}</h2>
          </div>
          {visible.length === 0 ? (
            <EmptyState title="No tasks match these filters" message="Try different search or filter values." />
          ) : (
            <ul className="task-list">
              {visible.map((t) => (
                <TaskRow key={t.id} task={t} members={membersById} allTasks={tasks} tasksById={tasksByIdMap} showDependencyStatus />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
