import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { TaskCard } from '../components/TaskRow';
import { useSession } from '../context/SessionContext';
import {
  dashboardStats,
  formatHours,
  individualTeamProgress,
  myTasks,
  pendingReviewsFor,
} from '../lib/taskUtils';
import { PROVISIONAL_EFFORT_NOTE, TASK_STATUS_LABELS, type Member, type Task } from '../types/task';

/** Consistent display order for the four team members (others keep backend order after them). */
const TEAM_DISPLAY_ORDER = ['Tahura', 'Helia', 'Sajjad', 'Ali'];

function teamOrder(displayName: string): number {
  const index = TEAM_DISPLAY_ORDER.indexOf(displayName);
  return index === -1 ? TEAM_DISPLAY_ORDER.length : index;
}

export function DashboardPage({ tasks, members }: { tasks: Task[]; members: Member[] }) {
  const { currentUserId } = useSession();
  const stats = useMemo(() => dashboardStats(tasks), [tasks]);
  const membersById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const mine = useMemo(() => myTasks(tasks, currentUserId), [tasks, currentUserId]);
  const myActive = useMemo(
    () => mine.filter((t) => t.status !== 'completed').slice(0, 5),
    [mine],
  );
  const waitingReviews = useMemo(
    () => tasks.filter((t) => t.status === 'under_review'),
    [tasks],
  );
  const currentMember = useMemo(
    () => members.find((m) => m.id === currentUserId) ?? null,
    [members, currentUserId],
  );
  const pendingMine = useMemo(() => pendingReviewsFor(tasks, currentUserId), [tasks, currentUserId]);
  const pendingCount = currentMember ? pendingMine.length : waitingReviews.length;
  const teamProgress = useMemo(
    () => [...individualTeamProgress(tasks, members)].sort(
      (a, b) => teamOrder(a.displayName) - teamOrder(b.displayName),
    ),
    [tasks, members],
  );

  const statusSegments = useMemo(() => [
    { status: 'completed' as const, count: stats.completed },
    { status: 'in_progress' as const, count: stats.inProgress },
    { status: 'under_review' as const, count: stats.underReview },
    { status: 'blocked' as const, count: stats.blocked },
    { status: 'not_started' as const, count: stats.notStarted },
  ], [stats]);

  return (
    <div className="page">
      <header className="page-header">
        <h1>Dashboard</h1>
      </header>

      <section className="panel" aria-labelledby="progress-heading">
        <h2 id="progress-heading">Project progress</h2>
        <div className="summary-row">
          <div>
            <p className="summary-label">Completed</p>
            <p className="summary-value">{stats.completed}</p>
            <p className="summary-detail">
              {stats.completionPercent.toFixed(1)}% of {stats.total} tasks
            </p>
          </div>
          <div>
            <p className="summary-label">Weighted Progress</p>
            <p className="summary-value">{stats.weightedPercent.toFixed(1)}%</p>
            <p className="summary-detail">
              {formatHours(stats.completedEffort)}h of 735.5h completed effort
            </p>
          </div>
          <div>
            <p className="summary-label">Pending your review</p>
            <p className="summary-value">
              <Link to="/reviews">{pendingCount}</Link>
            </p>
            <p className="summary-detail">
              {currentMember ? 'Eligible for you to review' : 'Waiting for review'}
            </p>
          </div>
        </div>
        <div className="status-bar" role="img" aria-label={`Status distribution: ${statusSegments.map((s) => `${TASK_STATUS_LABELS[s.status]} ${s.count}`).join(', ')}`}>
          {statusSegments.map((s) => (
            <div
              key={s.status}
              className={`status-segment status-${s.status}`}
              style={{ width: `${stats.total ? (s.count / stats.total) * 100 : 0}%` }}
            />
          ))}
        </div>
        <ul className="status-legend">
          {statusSegments.map((s) => (
            <li key={s.status}>
              <span className={`legend-dot status-${s.status}`} aria-hidden="true" />
              {TASK_STATUS_LABELS[s.status]}: {s.count}
            </li>
          ))}
        </ul>
      </section>

      <section className="panel" aria-labelledby="individual-progress-heading">
        <h2 id="individual-progress-heading">Individual Team Progress</h2>
        <p className="team-progress-note">
          Based on each member&apos;s suggested tasks. A task completed by someone else no
          longer counts against the member it was suggested to.
        </p>
        {teamProgress.length === 0 ? (
          <p className="muted">No team members to show.</p>
        ) : (
          <ul className="team-progress-list">
            {teamProgress.map((p) => (
              <li key={p.memberId} className="team-progress-row">
                <div className="team-progress-head">
                  <span className="team-progress-name">{p.displayName}</span>
                  <span className="team-progress-value">
                    {p.percent === null ? '—' : `${p.percent.toFixed(1)}%`}
                  </span>
                </div>
                <div
                  className="team-progress-bar"
                  role="progressbar"
                  aria-label={`${p.displayName} progress`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={p.percent ?? undefined}
                  aria-valuetext={
                    p.percent === null
                      ? 'No eligible workload'
                      : `${p.percent.toFixed(1)} percent`
                  }
                >
                  <div
                    className="team-progress-fill"
                    style={{ width: `${p.percent ?? 0}%` }}
                  />
                </div>
                <p className="team-progress-detail">
                  {p.percent === null
                    ? 'No eligible workload'
                    : `${formatHours(p.completedEffort)}h of ${formatHours(p.eligibleEffort)}h`}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="two-column">
        <section className="panel" aria-labelledby="my-tasks-heading">
          <h2 id="my-tasks-heading">My Tasks</h2>
          {currentMember ? (
            mine.length === 0 ? (
              <p className="muted">No tasks started by you yet.</p>
            ) : myActive.length > 0 ? (
              <ul className="task-card-list">
                {myActive.map((t) => <TaskCard key={t.id} task={t} members={membersById} />)}
              </ul>
            ) : (
              <p className="muted">All your tasks are Completed.</p>
            )
          ) : (
            <p className="muted">Choose a member on the login page to see their tasks.</p>
          )}
          <p><Link to="/my-tasks">Open My Tasks →</Link></p>
        </section>

        <section className="panel" aria-labelledby="reviews-heading">
          <h2 id="reviews-heading">Waiting for review</h2>
          {waitingReviews.length === 0 ? (
            <p className="muted">No tasks are waiting for review.</p>
          ) : (
            <ul className="task-card-list">
              {waitingReviews.slice(0, 5).map((t) => <TaskCard key={t.id} task={t} members={membersById} />)}
            </ul>
          )}
          <p><Link to="/reviews">Open Reviews →</Link></p>
        </section>
      </div>

      <p className="footnote">{PROVISIONAL_EFFORT_NOTE}</p>
    </div>
  );
}
