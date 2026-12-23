import { useState, type ReactNode } from 'react';
import { formatHours } from '../lib/taskUtils';
import { TASK_STATUS_LABELS, type Member, type Task, type TaskStatus } from '../types/task';
import { AlertIcon, CheckCircleIcon, CopyIcon } from './icons';

/** Status pill. Colour is always paired with the text label (never colour-only). */
export function StatusBadge({ status }: { status: TaskStatus }) {
  return (
    <span className={`status-badge status-${status}`}>
      {TASK_STATUS_LABELS[status]}
    </span>
  );
}

/** Expected effort with the full PERT range on hover and a provisional marker. */
export function EffortDisplay({ task }: { task: Task }) {
  const { low, mostLikely, high, expected } = task.effort;
  return (
    <span
      className="effort"
      title={`Low ${formatHours(low)}h · Most likely ${formatHours(mostLikely)}h · High ${formatHours(high)}h · Expected ${formatHours(expected)}h`}
    >
      {formatHours(expected)}h
      {task.effortProvisional && (
        <span className="effort-provisional" title="Provisional 1/1/1/1 estimate pending re-elicitation">
          provisional
        </span>
      )}
    </span>
  );
}

/**
 * Task ID. With `withCopy` (task-details header) it carries a one-click copy
 * control for Telegram captions; in dense lists it renders as plain code.
 */
export function TaskIdWithCopy({ taskId, withCopy = true }: { taskId: string; withCopy?: boolean }) {
  const [copied, setCopied] = useState(false);
  if (!withCopy) return <code className="task-id-plain">{taskId}</code>;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(taskId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable (permissions/insecure context): the ID stays
      // visible/selectable for manual copy.
      setCopied(false);
    }
  };
  return (
    <span className="task-id-copy">
      <code>{taskId}</code>
      <button type="button" className="icon-button" onClick={copy} aria-label={`Copy task ID ${taskId}`}>
        <CopyIcon />
      </button>
      {copied && <span className="copy-feedback" role="status">Copied</span>}
    </span>
  );
}

/** Labelled member line. Suggested ≠ Actual is stated in text, not colour. */
export function MemberLine({
  label,
  member,
  emptyText,
}: {
  label: string;
  member: Member | null;
  emptyText: string;
}) {
  return (
    <span className="member-line">
      <span className="member-line-label">{label}:</span>{' '}
      {member ? <span>{member.displayName}</span> : <span className="muted">{emptyText}</span>}
    </span>
  );
}

export function SuggestedAssignee({ task, members }: { task: Task; members: Map<string, Member> }) {
  const member = task.suggestedAssigneeId ? (members.get(task.suggestedAssigneeId) ?? null) : null;
  return <MemberLine label="Suggested" member={member} emptyText="None recorded" />;
}

export function ActualExecutor({ task, members }: { task: Task; members: Map<string, Member> }) {
  const member = task.actualExecutorId ? (members.get(task.actualExecutorId) ?? null) : null;
  return <MemberLine label="Executor" member={member} emptyText="Not started" />;
}

export function ContributorList({ task, members }: { task: Task; members: Map<string, Member> }) {
  if (task.contributors.length === 0) return <span className="muted">None</span>;
  return (
    <span className="chip-row">
      {task.contributors.map((id) => (
        <span key={id} className="chip">{members.get(id)?.displayName ?? id}</span>
      ))}
    </span>
  );
}

/** Dependency completion in words (never colour-only). */
export function DependencyStatusText({ completed, total }: { completed: number; total: number }) {
  if (total === 0) return <span className="muted">No hard dependencies</span>;
  return (
    <span>
      {completed} of {total} hard {total === 1 ? 'dependency' : 'dependencies'} completed
    </span>
  );
}

export function EmptyState({
  title,
  message,
  children,
}: {
  title: string;
  message: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty-state" role="status">
      <h3>{title}</h3>
      <p>{message}</p>
      {children}
    </div>
  );
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="loading-state" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error-state" role="alert">
      <AlertIcon size={20} />
      <div>
        <h3>Something went wrong</h3>
        <p>{message}</p>
        {onRetry && (
          <button type="button" className="button button-secondary" onClick={onRetry}>
            Retry
          </button>
        )}
      </div>
    </div>
  );
}

export function SuccessNote({ children }: { children: ReactNode }) {
  return (
    <p className="success-note">
      <CheckCircleIcon size={16} /> {children}
    </p>
  );
}
