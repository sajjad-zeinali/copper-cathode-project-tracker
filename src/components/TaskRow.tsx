import { memo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { dependencyStatus } from '../lib/taskUtils';
import type { Member, Task } from '../types/task';
import { ActualExecutor, DependencyStatusText, EffortDisplay, StatusBadge, SuggestedAssignee, TaskIdWithCopy } from './ui';

/**
 * Shared task row used by All Tasks (flat/filtered), My Tasks and Reviews.
 * Shows ID, title, status, effort, Suggested Assignee and Actual Executor.
 */
export const TaskRow = memo(function TaskRow({
  task,
  members,
  allTasks,
  tasksById,
  showDependencyStatus = false,
  footer,
}: {
  task: Task;
  members: Map<string, Member>;
  allTasks: Task[];
  /** Prebuilt index shared across rows to avoid O(n²) lookups on large lists. */
  tasksById?: Map<string, Task>;
  showDependencyStatus?: boolean;
  footer?: ReactNode;
}) {
  const deps = showDependencyStatus ? dependencyStatus(task, allTasks, tasksById) : null;
  return (
    <li className="task-row">
      <div className="task-row-main">
        <TaskIdWithCopy taskId={task.id} withCopy={false} />
        <Link className="task-row-title" to={`/tasks/${encodeURIComponent(task.id)}`}>
          {task.title}
        </Link>
        {task.tags.includes('[COL]') && <span className="tag-chip" title="Collaborative task — independent non-author review required">[COL]</span>}
      </div>
      <div className="task-row-meta">
        <StatusBadge status={task.status} />
        <EffortDisplay task={task} />
        <SuggestedAssignee task={task} members={members} />
        <ActualExecutor task={task} members={members} />
        {deps && <DependencyStatusText completed={deps.hardCompleted} total={deps.hardTotal} />}
      </div>
      {footer}
    </li>
  );
});

/** Compact card variant for dashboard shortlists. */
export function TaskCard({
  task,
  members,
}: {
  task: Task;
  members: Map<string, Member>;
}) {
  return (
    <li className="task-card">
      <div className="task-card-top">
        <TaskIdWithCopy taskId={task.id} withCopy={false} />
        <StatusBadge status={task.status} />
      </div>
      <Link className="task-card-title" to={`/tasks/${encodeURIComponent(task.id)}`}>
        {task.title}
      </Link>
      <div className="task-card-meta">
        <EffortDisplay task={task} />
        <SuggestedAssignee task={task} members={members} />
        <ActualExecutor task={task} members={members} />
      </div>
    </li>
  );
}
