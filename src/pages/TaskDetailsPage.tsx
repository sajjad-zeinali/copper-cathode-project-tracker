import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CopyAiPromptButton } from '../components/CopyAiPromptButton';
import { LifecyclePanel } from '../components/LifecyclePanel';
import type { TaskRepository } from '../data/repository';
import {
  ContributorList,
  DependencyStatusText,
  EffortDisplay,
  EmptyState,
  StatusBadge,
  TaskIdWithCopy,
} from '../components/ui';
import { dependencyStatus, downstreamIds, formatHours } from '../lib/taskUtils';
import type { ActivityEntry, Member, ReviewEntry, Task, WbsNode } from '../types/task';

function Section({ title, className, children }: { title: string; className?: string; children: React.ReactNode }) {
  const id = `sec-${title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
  return (
    <section className={`panel detail-section${className ? ` ${className}` : ''}`} aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

function Prose({ text }: { text: string }) {
  return text && text !== '—' ? <p className="prose">{text}</p> : <p className="muted">None recorded.</p>;
}

function DependencyList({
  label,
  ids,
  tasksById,
  note,
}: {
  label: string;
  ids: string[];
  tasksById: Map<string, Task>;
  note?: string;
}) {
  const empty = ids.length === 0;
  return (
    <div>
      <div className="dep-row">
        <h3 className="subsection-title">{label}</h3>
        {empty && <span className="muted small">None</span>}
      </div>
      {note && !empty && <p className="muted small">{note}</p>}
      {!empty && (
        <ul className="dependency-list">
          {ids.map((id) => {
            const dep = tasksById.get(id);
            return (
              <li key={id}>
                <TaskIdWithCopy taskId={id} withCopy={false} />
                {dep ? (
                  <>
                    <Link to={`/tasks/${encodeURIComponent(id)}`}>{dep.title}</Link>{' '}
                    <StatusBadge status={dep.status} />
                  </>
                ) : (
                  <span className="muted">Unknown task</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Events that progress a started task beyond the accidental-start window. */
const PROGRESSING_EVENT_TYPES = new Set([
  'contributor_added',
  'blocked',
  'unblocked',
  'submitted_for_review',
  'review_approved',
  'review_rejected',
]);

/** Defence in depth: only render clickable links to the approved Telegram domain. */
const TELEGRAM_URL_RE = /^https:\/\/t\.me\/\S+$/;
function isTelegramUrl(value: string | null): value is string {
  return value !== null && value.length <= 513 && TELEGRAM_URL_RE.test(value);
}

const EVENT_LABELS: Record<string, string> = {
  started: 'Started',
  contributor_added: 'Contributor added',
  blocked: 'Blocked',
  unblocked: 'Unblocked',
  released: 'Released',
  submitted_for_review: 'Submitted for review',
  review_approved: 'Review approved',
  review_rejected: 'Review rejected',
  suggested_assignee_changed: 'Suggested Assignee changed',
};

const PREVIEW_REPO: TaskRepository = {
  listMembers: async () => [],
  listNodes: async () => [],
  listTasks: async () => [],
  getTask: async () => undefined,
  getTaskActivity: async () => [],
  getTaskReviews: async () => [],
  startTask: async () => { throw new Error('Lifecycle actions are unavailable in local preview mode.'); },
  undoStart: async () => { throw new Error('Lifecycle actions are unavailable in local preview mode.'); },
  addContributor: async () => { throw new Error('Lifecycle actions are unavailable in local preview mode.'); },
  blockTask: async () => { throw new Error('Lifecycle actions are unavailable in local preview mode.'); },
  unblockTask: async () => { throw new Error('Lifecycle actions are unavailable in local preview mode.'); },
  releaseTask: async () => { throw new Error('Lifecycle actions are unavailable in local preview mode.'); },
  submitForReview: async () => { throw new Error('Lifecycle actions are unavailable in local preview mode.'); },
  reviewTask: async () => { throw new Error('Lifecycle actions are unavailable in local preview mode.'); },
  setSuggestedAssignee: async () => { throw new Error('Lifecycle actions are unavailable in local preview mode.'); },
};

export function TaskDetailsPage({
  tasks,
  members,
  nodes = [],
  repository: repositoryProp,
  currentUserId = null,
  currentIsOwner = false,
  canMutate = false,
  onDataChange,
}: {
  tasks: Task[];
  members: Member[];
  nodes?: WbsNode[];
  repository?: TaskRepository;
  currentUserId?: string | null;
  currentIsOwner?: boolean;
  canMutate?: boolean;
  onDataChange?: () => Promise<void> | void;
}) {
  const repository = repositoryProp ?? PREVIEW_REPO;
  const { taskId: rawId } = useParams();
  // The router already decodes params; a second decode of a hand-crafted
  // malformed escape (e.g. "%E0%A4%A") would throw URIError and blank the
  // page, so fall back to the raw value and let the not-found state show.
  let taskId = '';
  if (rawId) {
    try {
      taskId = decodeURIComponent(rawId);
    } catch {
      taskId = rawId;
    }
  }
  const membersById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const tasksById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const task = tasksById.get(taskId);

  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [reviews, setReviews] = useState<ReviewEntry[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  // Sequence guard: history loads are async, so a slow load for the previous
  // task must not overwrite the current task's history when it resolves late.
  const historySeqRef = useRef(0);
  const currentTaskId = task?.id ?? null;

  const loadHistory = useCallback(async () => {
    if (!currentTaskId) return;
    const seq = ++historySeqRef.current;
    try {
      const [a, r] = await Promise.all([
        repository.getTaskActivity(currentTaskId),
        repository.getTaskReviews(currentTaskId),
      ]);
      if (historySeqRef.current !== seq) return;
      setActivity(a);
      setReviews(r);
      setHistoryError(null);
    } catch (err) {
      if (historySeqRef.current !== seq) return;
      // Never leave the previous task's history on screen after a failed load.
      setActivity([]);
      setReviews([]);
      setHistoryError(err instanceof Error ? err.message : 'Failed to load history.');
    }
  }, [repository, currentTaskId]);

  useEffect(() => {
    // Clear the previous task's history immediately on navigation so stale
    // entries are never shown under the new task while its load is pending.
    setActivity([]);
    setReviews([]);
    setHistoryError(null);
    void loadHistory();
    return () => {
      historySeqRef.current += 1;
    };
  }, [loadHistory]);

  const handleMutated = useCallback(async () => {
    await onDataChange?.();
    await loadHistory();
  }, [onDataChange, loadHistory]);

  const deps = useMemo(
    () => (task ? dependencyStatus(task, tasks, tasksById) : null),
    [task, tasks, tasksById],
  );
  const downstream = useMemo(
    () => (task ? downstreamIds(task.id, tasks) : []),
    [task, tasks],
  );
  // Display mirror of the undo_start_task window (server re-enforces it):
  // In Progress, caller is the executor, and nothing has progressed the
  // task since the latest 'started' event.
  const canUndoStart = useMemo(() => {
    if (!task) return false;
    const lastStartedIndex = activity.reduce((acc, a, i) => (a.eventType === 'started' ? i : acc), -1);
    return task.status === 'in_progress' &&
      currentUserId !== null &&
      task.actualExecutorId === currentUserId &&
      task.contributors.length === 0 &&
      lastStartedIndex >= 0 &&
      !activity.slice(lastStartedIndex + 1).some((a) => PROGRESSING_EVENT_TYPES.has(a.eventType));
  }, [activity, task, currentUserId]);

  if (!task || !deps) {
    return (
      <div className="page">
        <EmptyState
          title="Task not found"
          message={`No task with ID “${taskId}” exists. Check the ID from All Tasks.`}
        >
          <p><Link to="/tasks">← Back to All Tasks</Link></p>
        </EmptyState>
      </div>
    );
  }
  const reviewer = task.reviewerId ? (membersById.get(task.reviewerId) ?? null) : null;
  const suggestedMember = task.suggestedAssigneeId ? (membersById.get(task.suggestedAssigneeId) ?? null) : null;
  const executorMember = task.actualExecutorId ? (membersById.get(task.actualExecutorId) ?? null) : null;
  const currentUser = currentUserId ? (membersById.get(currentUserId) ?? null) : null;

  return (
    <div className="page">
      <p className="back-link"><Link to="/tasks">← All Tasks</Link></p>

      <header className="detail-header">
        <div className="detail-title-row">
          <TaskIdWithCopy taskId={task.id} />
          <StatusBadge status={task.status} />
          {task.tags.includes('[COL]') && <span className="tag-chip">[COL]</span>}
          <CopyAiPromptButton
            task={task}
            currentUser={currentUser}
            allTasks={tasks}
            members={members}
            nodes={nodes}
          />
        </div>
        <h1>{task.title}</h1>
        <p className="muted">
          {task.categoryLabel} · {task.complexity} complexity
        </p>
      </header>

      <div className="detail-grid">
          <section className="panel detail-section detail-desc" aria-labelledby="sec-description">
            <h2 id="sec-description">Description</h2>
            <Prose text={task.description} />
            <h3 className="subsection-title">Expected Output</h3>
            <Prose text={task.expectedOutput} />
            <h3 className="subsection-title">Definition of Done</h3>
            <Prose text={task.definitionOfDone} />
            <h3 className="subsection-title">Inputs</h3>
            <Prose text={task.inputsText} />
            <h3 className="subsection-title">Collaboration and verification</h3>
            <Prose text={task.collaborationText} />
          </section>

          <div className="detail-side">
          <LifecyclePanel
            key={task.id}
            task={task}
            members={members}
            allTasks={tasks}
            tasksById={tasksById}
            canUndoStart={canUndoStart}
            currentUserId={currentUserId}
            currentIsOwner={currentIsOwner}
            canMutate={canMutate}
            repository={repository}
            onDone={handleMutated}
          />

          <div className="panel detail-people">
            <h2>People and effort</h2>
            <dl className="meta-list">
              <div>
                <dt>Suggested Assignee</dt>
                <dd>
                  {suggestedMember ? <span>{suggestedMember.displayName}</span> : <span className="muted">None recorded</span>}
                </dd>
              </div>
              <div>
                <dt>Actual Executor</dt>
                <dd>{executorMember ? <span>{executorMember.displayName}</span> : <span className="muted">Not started</span>}</dd>
              </div>
              <div>
                <dt>Contributors</dt>
                <dd><ContributorList task={task} members={membersById} /></dd>
              </div>
              <div>
                <dt>Reviewer</dt>
                <dd>{reviewer ? <span>{reviewer.displayName}</span> : <span className="muted">None yet</span>}</dd>
              </div>
              {task.blockedReason && (
                <div>
                  <dt>Blocked reason</dt>
                  <dd>{task.blockedReason}</dd>
                </div>
              )}
              <div>
                <dt>Expected Effort</dt>
                <dd>
                  <EffortDisplay task={task} />
                  <span className="muted small block">
                    Low {formatHours(task.effort.low)}h · Most likely {formatHours(task.effort.mostLikely)}h ·{' '}
                    High {formatHours(task.effort.high)}h
                    {task.effortProvisional && ' · provisional estimate'}
                  </span>
                </dd>
              </div>
              <div>
                <dt>Telegram reference</dt>
                <dd>
                  {task.telegramRef && isTelegramUrl(task.telegramRef) ? (
                    <a className="telegram-link" href={task.telegramRef} target="_blank" rel="noreferrer">
                      {task.telegramRef.replace(/^https?:\/\//, '')}
                    </a>
                  ) : task.telegramRef ? (
                    <span className="telegram-link">{task.telegramRef}</span>
                  ) : (
                    <span className="muted">Add one when submitting for review</span>
                  )}
                </dd>
              </div>
              <div>
                <dt>Skills</dt>
                <dd>{task.skills !== '—' ? task.skills : <span className="muted">None recorded</span>}</dd>
              </div>
              <div>
                <dt>Report map</dt>
                <dd>{task.mapRef !== '—' ? task.mapRef : <span className="muted">None recorded</span>}</dd>
              </div>
            </dl>
          </div>
          </div>

          <Section title="Dependencies" className="detail-deps">
            {deps.hardTotal > 0 && (
              <DependencyStatusText completed={deps.hardCompleted} total={deps.hardTotal} />
            )}
            {deps.approvalBlocked && (
              <p className="warning-note" role="note">
                Approval waits until all hard dependencies are completed.
                Starting and submitting are not blocked.
              </p>
            )}
            <DependencyList
              label="Hard dependencies"
              ids={task.hardDependencyIds}
              tasksById={tasksById}
              note="Must be completed before approval."
            />
            <DependencyList
              label="Conditional dependencies"
              ids={task.conditionalDependencyIds}
              tasksById={tasksById}
            />
            <DependencyList
              label="Downstream tasks"
              ids={downstream}
              tasksById={tasksById}
            />
            <h3 className="subsection-title">Decision gates</h3>
            <Prose text={task.gateText} />
            {task.decRefs.length > 0 && (
              <p className="muted small">
                DEC references: {task.decRefs.join(', ')}
              </p>
            )}
          </Section>

          <Section title="Review notes" className="detail-reviews">
            {historyError && <p className="form-errors" role="alert">Could not load history: {historyError}</p>}
            {reviews.length === 0 ? (
              <p className="muted">No reviews yet.</p>
            ) : (
              <ul className="history-list">
                {reviews.map((r) => (
                  <li key={r.id}>
                    <strong>{r.decision === 'approved' ? 'Approved' : 'Rejected'}</strong>
                    {' by '}{membersById.get(r.reviewerId)?.displayName ?? r.reviewerId}
                    {' · cycle '}{r.cycleNo}
                    {' · '}{new Date(r.createdAt).toLocaleString()}
                    {r.notes && <span className="block">“{r.notes}”</span>}
                    {r.telegramRefAtReview && (
                      <span className="block small">
                        Telegram at review:{' '}
                        {isTelegramUrl(r.telegramRefAtReview) ? (
                          <a href={r.telegramRefAtReview} target="_blank" rel="noreferrer">{r.telegramRefAtReview}</a>
                        ) : (
                          <span>{r.telegramRefAtReview}</span>
                        )}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Activity history" className="detail-activity">
            {activity.length === 0 ? (
              <p className="muted">No activity yet.</p>
            ) : (
              <ol className="history-list">
                {activity.map((a) => (
                  <li key={a.id}>
                    <strong>{a.payload?.undo_start === true ? 'Start undone' : (EVENT_LABELS[a.eventType] ?? a.eventType)}</strong>
                    {' by '}{membersById.get(a.actorId)?.displayName ?? a.actorId}
                    {' · '}{new Date(a.createdAt).toLocaleString()}
                    {a.details && <span className="block">“{a.details}”</span>}
                  </li>
                ))}
              </ol>
            )}
          </Section>
      </div>
    </div>
  );
}
