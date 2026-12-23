import { Link } from 'react-router-dom';
import { TaskCard } from '../components/TaskRow';
import { EmptyState } from '../components/ui';
import { useSession } from '../context/SessionContext';
import {
  dashboardStats,
  formatHours,
  myTasks,
  pendingReviewsFor,
} from '../lib/taskUtils';
import { PROVISIONAL_EFFORT_NOTE, TASK_STATUS_LABELS, type Member, type Task } from '../types/task';

function StatCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="stat-card">
      <p className="stat-label">{label}</p>
      <p className="stat-value">{value}</p>
      {detail && <p className="stat-detail">{detail}</p>}
    </div>
  );
}

export function DashboardPage({ tasks, members }: { tasks: Task[]; members: Member[] }) {
  const { currentUserId } = useSession();
  const stats = dashboardStats(tasks);
  const membersById = new Map(members.map((m) => [m.id, m]));
  const mine = myTasks(tasks, currentUserId);
  const myActive = mine.filter((t) => t.status !== 'completed').slice(0, 5);
  const waitingReviews = tasks.filter((t) => t.status === 'under_review');
  const pendingMine = pendingReviewsFor(tasks, currentUserId);
  const currentMember = members.find((m) => m.id === currentUserId) ?? null;

  const statusSegments = [
    { status: 'completed' as const, count: stats.completed },
    { status: 'in_progress' as const, count: stats.inProgress },
    { status: 'under_review' as const, count: stats.underReview },
    { status: 'blocked' as const, count: stats.blocked },
    { status: 'not_started' as const, count: stats.notStarted },
  ];

  return (
    <div className="page">
      <header className="page-header">
        <h1>Dashboard</h1>
      </header>

      <section className="stat-grid" aria-label="Project totals">
        <StatCard label="Total Tasks" value={String(stats.total)} />
        <StatCard label="Completed" value={String(stats.completed)} detail={`${stats.completionPercent.toFixed(1)}% of tasks`} />
        <StatCard label="Not Started" value={String(stats.notStarted)} />
        <StatCard
          label="Weighted Progress"
          value={`${stats.weightedPercent.toFixed(1)}%`}
          detail={`${formatHours(stats.completedEffort)}h of 735.5h completed effort`}
        />
        <StatCard
          label="Pending your review"
          value={String(currentMember ? pendingMine.length : waitingReviews.length)}
          detail={currentMember ? 'Eligible for you to review' : 'Waiting for review'}
        />
      </section>

      <section className="panel" aria-labelledby="status-chart-heading">
        <h2 id="status-chart-heading">Tasks by status</h2>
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
              {stats.total ? ` (${((s.count / stats.total) * 100).toFixed(1)}%)` : ''}
            </li>
          ))}
        </ul>
      </section>

      <div className="two-column">
        <section className="panel" aria-labelledby="my-tasks-heading">
          <h2 id="my-tasks-heading">My Tasks</h2>
          {currentMember ? (
            mine.length === 0 ? (
              <EmptyState
                title="No tasks started by you yet"
                message="Tasks appear here once you start one or are added as a contributor."
              />
            ) : myActive.length > 0 ? (
              <ul className="task-card-list">
                {myActive.map((t) => <TaskCard key={t.id} task={t} members={membersById} />)}
              </ul>
            ) : (
              <p className="muted">All your tasks are Completed.</p>
            )
          ) : (
            <EmptyState
              title="No member selected"
              message="Choose a member on the login page to see their tasks here."
            />
          )}
          <p><Link to="/my-tasks">Open My Tasks →</Link></p>
        </section>

        <section className="panel" aria-labelledby="reviews-heading">
          <h2 id="reviews-heading">Waiting for review</h2>
          {waitingReviews.length === 0 ? (
            <EmptyState
              title="No tasks are Under Review"
              message="Submitted tasks will appear here."
            />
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
