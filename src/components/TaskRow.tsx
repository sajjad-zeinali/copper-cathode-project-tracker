import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { dependencyStatus } from '../lib/taskUtils';
import type { Member, Task } from '../types/task';
import { ActualExecutor, DependencyStatusText, EffortDisplay, StatusBadge, SuggestedAssignee, TaskIdWithCopy } from './ui';

/**
 * Shared task row used by All Tasks (flat/filtered), My Tasks and Reviews.
 * Shows ID, title, status, effort, Suggested Assignee and Actual Executor.
 */
export function TaskRow({
  task,
  members,
  allTasks,
  showDependencyStatus = false,
  footer,
}: {
  task: Task;
  members: Map<string, Member>;
  allTasks: Task[];
  showDependencyStatus?: boolean;
  footer?: ReactNode;
}) {
  const deps = dependencyStatus(task, allTasks);
  return (
    <li className="task-row">
      <div className="task-row-main">
        <TaskIdWithCopy taskId={task.id} />
        <Link className="task-row-title" to={`/tasks/${encodeURIComponent(task.id)}`}>
          {task.title}
        </Link>
        {task.tags.includes('[COL]') && <span className="tag-chip" title="Collaborative task — independent non-author review required">[COL]</span>}
        {task.effortProvisional && <span className="tag-chip tag-chip-muted">provisional effort</span>}
      </div>
      <div className="task-row-meta">
        <StatusBadge status={task.status} />
        <EffortDisplay task={task} />
        <SuggestedAssignee task={task} members={members} />
        <ActualExecutor task={task} members={members} />
        {showDependencyStatus && (
          <DependencyStatusText completed={deps.hardCompleted} total={deps.hardTotal} />
        )}
      </div>
      {footer}
    </li>
  );
}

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
        <TaskIdWithCopy taskId={task.id} />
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
