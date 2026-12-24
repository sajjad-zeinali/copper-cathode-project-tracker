import { useEffect, useMemo, useState } from 'react';
import type { TaskRepository } from '../data/repository';
import { dependencyStatus, reviewEligibility } from '../lib/taskUtils';
import type { Member, Task } from '../types/task';

/**
 * Lifecycle actions (Phase 07C): every button calls the approved RPC through
 * the repository; the server re-checks identity and all guards (A3/A4/A5/A6).
 * Client-side disabling is guidance only — server errors are always shown.
 * In local preview mode (`canMutate=false`) everything stays disabled.
 */
export function LifecyclePanel({
  task,
  members,
  allTasks,
  tasksById,
  canUndoStart = false,
  currentUserId,
  currentIsOwner,
  canMutate,
  repository,
  onDone,
}: {
  task: Task;
  members: Member[];
  /** Full task list for display-side review/dependency checks (server still enforces). */
  allTasks?: Task[];
  /** Optional prebuilt index for allTasks, shared with the parent view. */
  tasksById?: Map<string, Task>;
  /**
   * Display-side mirror of the undo_start window (executor, In Progress, no
   * progression after the latest start). The server RPC re-enforces every
   * condition; this only decides whether the Undo Start button is offered.
   */
  canUndoStart?: boolean;
  currentUserId: string | null;
  currentIsOwner: boolean;
  canMutate: boolean;
  repository: TaskRepository;
  onDone: () => Promise<void> | void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [contributorId, setContributorId] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const [telegramRef, setTelegramRef] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const [suggestedId, setSuggestedId] = useState<string>(task.suggestedAssigneeId ?? '');

  // Keep the advisory editor in sync when the displayed task (or its saved
  // Suggested Assignee) changes — this panel is reused across navigations.
  useEffect(() => {
    setSuggestedId(task.suggestedAssigneeId ?? '');
  }, [task.id, task.suggestedAssigneeId]);

  const isExecutor = currentUserId !== null && task.actualExecutorId === currentUserId;
  // Memoized so typing in form inputs does not rebuild the full task index.
  const reviewCheck = useMemo(
    () => reviewEligibility(task, currentUserId, allTasks ?? [task], tasksById),
    [task, currentUserId, allTasks, tasksById],
  );
  const approvalBlocked = useMemo(
    () => dependencyStatus(task, allTasks ?? [task], tasksById).approvalBlocked,
    [task, allTasks, tasksById],
  );

  async function run(label: string, action: () => Promise<void>, success: string) {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      await action();
      setContributorId('');
      setBlockReason('');
      setTelegramRef('');
      setReviewNotes('');
      setConfirmRelease(false);
      setConfirmUndo(false);
      setNotice(success);
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  // Server rule (add_contributor): the executor may add anyone, while a
  // non-executor may only add themselves. Mirror it to avoid offering options
  // the RPC is guaranteed to reject.
  const memberOptions = useMemo(
    () => members.filter(
      (m) => m.id !== task.actualExecutorId && !task.contributors.includes(m.id) &&
        (isExecutor || m.id === currentUserId),
    ),
    [members, task.actualExecutorId, task.contributors, isExecutor, currentUserId],
  );
  const telegramRefValue = telegramRef.trim();
  const telegramRefInvalid = telegramRefValue.length > 0 &&
    (!/^https:\/\/t\.me\/\S+$/.test(telegramRefValue) || telegramRefValue.length > 513);

  return (
    <section className="panel lifecycle-panel" aria-labelledby="lifecycle-heading">
      <h2 id="lifecycle-heading">Lifecycle actions</h2>
      {!canMutate && (
        <p className="muted small">
          Read-only local preview — sign in to make changes.
        </p>
      )}

      {task.status === 'not_started' && (
        <div className="action-row">
          <button
            type="button"
            className="button button-primary"
            disabled={!canMutate || busy !== null}
            onClick={() => void run('start', () => repository.startTask(task.id), 'Task started. You are the Actual Executor.')}
          >
            {busy === 'start' ? 'Starting…' : 'Start task'}
          </button>
          <span className="muted small">Anyone can start — you become the Actual Executor.</span>
        </div>
      )}

      {(task.status === 'in_progress' || task.status === 'blocked') && (
        <>
          <div className="action-row">
            <label htmlFor="contributor-select">Add contributor</label>
            <select
              id="contributor-select"
              value={contributorId}
              onChange={(e) => setContributorId(e.target.value)}
              disabled={!canMutate || busy !== null}
            >
              <option value="">Choose member…</option>
              {memberOptions.map((m) => (
                <option key={m.id} value={m.id}>{m.displayName}</option>
              ))}
            </select>
            <button
              type="button"
              className="button button-secondary"
              disabled={!canMutate || busy !== null || !contributorId}
              onClick={() => void run(
                'contributor',
                () => repository.addContributor(task.id, contributorId),
                'Contributor added.',
              )}
            >
              {busy === 'contributor' ? 'Adding…' : 'Add'}
            </button>
          </div>
          <p className="muted small">
            {isExecutor
              ? 'The executor can add a contributor; other members can add only themselves.'
              : 'You can add yourself as a contributor; the executor can add others.'}
          </p>

          {task.status === 'in_progress' && (
            <div className="action-row">
              <label htmlFor="block-reason">Block reason</label>
              <input
                id="block-reason"
                type="text"
                value={blockReason}
                onChange={(e) => setBlockReason(e.target.value)}
                disabled={!canMutate || !isExecutor || busy !== null}
                placeholder="Why is this blocked?"
              />
              <button
                type="button"
                className="button button-secondary"
                disabled={!canMutate || !isExecutor || busy !== null || !blockReason.trim()}
                onClick={() => void run('block', () => repository.blockTask(task.id, blockReason.trim()), 'Task blocked.')}
              >
                {busy === 'block' ? 'Blocking…' : 'Block'}
              </button>
              {!isExecutor && <span className="muted small">Executor only.</span>}
            </div>
          )}

          {task.status === 'blocked' && (
            <div className="action-row">
              <button
                type="button"
                className="button button-secondary"
                disabled={!canMutate || !isExecutor || busy !== null}
                onClick={() => void run('unblock', () => repository.unblockTask(task.id), 'Task unblocked.')}
              >
                {busy === 'unblock' ? 'Unblocking…' : 'Unblock'}
              </button>
              {!isExecutor && <span className="muted small">Executor only.</span>}
            </div>
          )}

          {task.status === 'in_progress' && (
            <div className="action-row">
              <label htmlFor="telegram-ref">Telegram reference (optional)</label>
              <input
                id="telegram-ref"
                type="url"
                value={telegramRef}
                onChange={(e) => setTelegramRef(e.target.value)}
                disabled={!canMutate || !isExecutor || busy !== null}
                placeholder="https://t.me/…"
              />
              <button
                type="button"
                className="button button-primary"
                disabled={!canMutate || !isExecutor || busy !== null || telegramRefInvalid}
                onClick={() => void run(
                  'submit',
                  () => repository.submitForReview(task.id, telegramRefValue || null),
                  'Submitted for review.',
                )}
              >
                {busy === 'submit' ? 'Submitting…' : 'Submit for review'}
              </button>
              {!isExecutor && <span className="muted small">Executor only.</span>}
              {telegramRefInvalid && (
                <span className="muted small">Use a https://t.me/… link (max 513 characters).</span>
              )}
            </div>
          )}

          {task.status === 'in_progress' && canUndoStart && (
            <div className="action-row">
              {confirmUndo ? (
                <>
                  <span>
                    Undo your start? You’ll be removed as executor and the task returns
                    to Not Started. A record stays in Activity history.
                  </span>
                  <button
                    type="button"
                    className="button button-danger"
                    disabled={!canMutate || busy !== null}
                    onClick={() => void run('undo', async () => {
                      await repository.undoStart(task.id);
                      setConfirmUndo(false);
                    }, 'Start undone. Task returned to Not Started.')}
                  >
                    {busy === 'undo' ? 'Undoing…' : 'Confirm undo'}
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={busy !== null}
                    onClick={() => setConfirmUndo(false)}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={!canMutate || busy !== null}
                    onClick={() => setConfirmUndo(true)}
                  >
                    Undo Start
                  </button>
                  <span className="muted small">
                    Only right after starting, before any other activity.
                  </span>
                </>
              )}
            </div>
          )}
          {task.status === 'in_progress' && canMutate && isExecutor && !canUndoStart && (
            <p className="muted small">
              Undo Start is no longer available after other activity — use Release task instead.
            </p>
          )}

          <div className="action-row">
            {confirmRelease ? (
              <>
                <span>Release this task? It returns to Not Started; history is preserved.</span>
                <button
                  type="button"
                  className="button button-danger"
                  disabled={!canMutate || !isExecutor || busy !== null}
                  onClick={() => void run('release', async () => {
                    await repository.releaseTask(task.id);
                    setConfirmRelease(false);
                  }, 'Task released and returned to Not Started.')}
                >
                  {busy === 'release' ? 'Releasing…' : 'Confirm release'}
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={busy !== null}
                  onClick={() => setConfirmRelease(false)}
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                className="button button-secondary"
                disabled={!canMutate || !isExecutor || busy !== null}
                onClick={() => setConfirmRelease(true)}
              >
                Release task
              </button>
            )}
            {!isExecutor && <span className="muted small">Executor only.</span>}
          </div>
        </>
      )}

      {task.status === 'under_review' && (
        <div className="action-block">
          <p className="muted small">
            Release isn’t available while Under Review.
          </p>
          <label htmlFor="review-notes">Review notes</label>
          <input
            id="review-notes"
            type="text"
            value={reviewNotes}
            onChange={(e) => setReviewNotes(e.target.value)}
            disabled={!canMutate || busy !== null}
            placeholder="Required when rejecting"
          />
          {canMutate && !reviewCheck.eligible && (
            <p className="muted small">
              You cannot review this task: {reviewCheck.reasons.join(' ')}
            </p>
          )}
          {canMutate && reviewCheck.eligible && approvalBlocked && (
            <p className="muted small">
              Approval is blocked until every direct hard dependency is Completed.
              You can still reject with notes.
            </p>
          )}
          <p className="muted small">Rejecting returns the task to In Progress.</p>
          <div className="action-row">
            <button
              type="button"
              className="button button-primary"
              disabled={!canMutate || busy !== null || !reviewCheck.eligible || approvalBlocked}
              onClick={() => void run('approve', () => repository.reviewTask(task.id, 'approved', reviewNotes.trim() || null), 'Task approved and completed.')}
            >
              {busy === 'approve' ? 'Approving…' : 'Approve'}
            </button>
            <button
              type="button"
              className="button button-secondary"
              disabled={!canMutate || busy !== null || !reviewCheck.eligible || !reviewNotes.trim()}
              onClick={() => void run('reject', () => repository.reviewTask(task.id, 'rejected', reviewNotes.trim()), 'Task rejected and returned to In Progress.')}
            >
              {busy === 'reject' ? 'Rejecting…' : 'Reject'}
            </button>
          </div>
        </div>
      )}

      {task.status === 'completed' && (
        <p className="muted">This task is Completed.</p>
      )}

      <div className="action-block suggested-editor">
        <h3>Suggested Assignee (advisory)</h3>
        {currentIsOwner && canMutate ? (
          <div className="action-row">
            <label htmlFor="suggested-select" className="visually-hidden">Suggested Assignee</label>
            <select
              id="suggested-select"
              value={suggestedId}
              onChange={(e) => setSuggestedId(e.target.value)}
              disabled={busy !== null}
            >
              <option value="">None recorded</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>{m.displayName}</option>
              ))}
            </select>
            <button
              type="button"
              className="button button-secondary"
              disabled={busy !== null || suggestedId === (task.suggestedAssigneeId ?? '')}
              onClick={() => void run(
                'suggested',
                () => repository.setSuggestedAssignee(task.id, suggestedId || null),
                'Suggested Assignee updated.',
              )}
            >
              {busy === 'suggested' ? 'Saving…' : 'Save'}
            </button>
          </div>
        ) : (
          <p className="muted small">
            Only the project owner can change this. Anyone can start the task.
          </p>
        )}
      </div>

      {error && <p className="form-errors" role="alert">{error}</p>}
      {notice && <p className="success-note" role="status">{notice}</p>}
    </section>
  );
}
