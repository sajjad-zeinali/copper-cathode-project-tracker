import { useState } from 'react';
import type { TaskRepository } from '../data/repository';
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
  currentUserId,
  currentIsOwner,
  canMutate,
  repository,
  onDone,
}: {
  task: Task;
  members: Member[];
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
  const [suggestedId, setSuggestedId] = useState<string>(task.suggestedAssigneeId ?? '');

  const isExecutor = currentUserId !== null && task.actualExecutorId === currentUserId;

  async function run(label: string, action: () => Promise<void>, success: string) {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(success);
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  const memberOptions = members.filter((m) => m.id !== task.actualExecutorId);

  return (
    <section className="panel" aria-labelledby="lifecycle-heading">
      <h2 id="lifecycle-heading">Lifecycle actions</h2>
      {!canMutate && (
        <p className="muted small">
          Read-only local preview: sign in with the backend connected to use lifecycle actions.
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
          <span className="muted small">Any member may start; starting records you as Actual Executor.</span>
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
              onClick={() => void run('contributor', () => repository.addContributor(task.id, contributorId), 'Contributor added.')}
            >
              {busy === 'contributor' ? 'Adding…' : 'Add'}
            </button>
          </div>
          <p className="muted small">Only the executor, or the member themselves, may add a contributor.</p>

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
                onClick={() => void run('block', () => repository.blockTask(task.id, blockReason), 'Task blocked.')}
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
                disabled={!canMutate || !isExecutor || busy !== null}
                onClick={() => void run(
                  'submit',
                  () => repository.submitForReview(task.id, telegramRef.trim() || null),
                  'Submitted for review.',
                )}
              >
                {busy === 'submit' ? 'Submitting…' : 'Submit for review'}
              </button>
              {!isExecutor && <span className="muted small">Executor only.</span>}
            </div>
          )}

          <div className="action-row">
            {confirmRelease ? (
              <>
                <span>Release resets this cycle (history is preserved). Contributors: {task.contributors.length}.</span>
                <button
                  type="button"
                  className="button button-primary"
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
            Release is not available while Under Review. Approval requires every direct
            hard dependency to be Completed (enforced server-side); conditional
            dependencies never block. Reviewer independence (A4) is also enforced
            server-side.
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
          <div className="action-row">
            <button
              type="button"
              className="button button-primary"
              disabled={!canMutate || busy !== null}
              onClick={() => void run('approve', () => repository.reviewTask(task.id, 'approved', reviewNotes.trim() || null), 'Task approved and completed.')}
            >
              {busy === 'approve' ? 'Approving…' : 'Approve'}
            </button>
            <button
              type="button"
              className="button button-secondary"
              disabled={!canMutate || busy !== null || !reviewNotes.trim()}
              onClick={() => void run('reject', () => repository.reviewTask(task.id, 'rejected', reviewNotes), 'Task rejected and returned to In Progress.')}
            >
              {busy === 'reject' ? 'Rejecting…' : 'Reject'}
            </button>
          </div>
        </div>
      )}

      {task.status === 'completed' && (
        <p className="muted">This task is Completed. Its review and activity history are preserved below.</p>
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
              disabled={busy !== null}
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
            Only the project owner (Sajjad) may change or clear this. It never restricts
            who may start the task.
          </p>
        )}
      </div>

      {error && <p className="form-errors" role="alert">{error}</p>}
      {notice && <p className="success-note" role="status">{notice}</p>}
    </section>
  );
}
