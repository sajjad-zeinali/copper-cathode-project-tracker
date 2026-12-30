import { useMemo, useState } from 'react';
import { TaskRow } from '../components/TaskRow';
import { ChevronIcon } from '../components/icons';
import { EmptyState } from '../components/ui';
import { useSession } from '../context/SessionContext';
import { dependencyStatus, myTasksQueue, tasksById } from '../lib/taskUtils';
import type { Member, Task } from '../types/task';

/**
 * Personal work queue:
 *  - Next Tasks: unstarted work suggested to the member, ready tasks first,
 *    dependency-blocked tasks afterward (canonical WBS order within each group).
 *  - In Progress, Blocked & Under Review: tasks where the member is Actual
 *    Executor and the task is not Completed (including Blocked).
 *  - Completed Tasks: Completed tasks where the member is Actual Executor.
 * Reviewers and Contributors never create owned tasks here.
 */
function NextTaskRow({
  task,
  tasks,
  members,
  byId,
  group,
  order,
}: {
  task: Task;
  tasks: Task[];
  members: Map<string, Member>;
  byId: Map<string, Task>;
  group: 'ready' | 'blocked';
  order: number;
}) {
  const deps = dependencyStatus(task, tasks, byId);
  return (
    <TaskRow
      task={task}
      members={members}
      allTasks={tasks}
      tasksById={byId}
      showDependencyStatus={deps.hardTotal > 0}
      footer={(
        <div className="queue-footer">
          <span className={`queue-chip ${group === 'ready' ? 'queue-chip-ready' : 'queue-chip-blocked'}`}>
            {group === 'ready' ? 'Ready' : 'Blocked'}
          </span>
          <span className="queue-order">Order {order}</span>
          {group === 'blocked' && (
            <span className="muted small queue-blockers">
              {task.status === 'blocked' && task.blockedReason
                ? `Blocked reason: ${task.blockedReason}. `
                : ''}
              {deps.incompleteHardIds.length > 0
                ? `Waiting on ${deps.incompleteHardIds.join(', ')}`
                : 'Waiting on dependencies'}
            </span>
          )}
        </div>
      )}
    />
  );
}

export function MyTasksPage({ tasks, members }: { tasks: Task[]; members: Member[] }) {
  const { currentUserId, isPreview } = useSession();
  const [completedOpen, setCompletedOpen] = useState(false);

  const membersById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const tasksByIdMap = useMemo(() => tasksById(tasks), [tasks]);
  const currentMember = useMemo(
    () => members.find((m) => m.id === currentUserId) ?? null,
    [members, currentUserId],
  );
  const queue = useMemo(
    () => myTasksQueue(tasks, currentUserId, tasksByIdMap),
    [tasks, currentUserId, tasksByIdMap],
  );
  const nextCount = queue.readyNext.length + queue.blockedNext.length;

  return (
    <div className="page my-tasks-page">
      <header className="page-header">
        <div>
          <h1>My Tasks</h1>
          <p className="page-subtitle">
            Your next recommended work, tasks you execute, and work you have completed.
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
      ) : (
        <div className="my-tasks-grid">
          <div className="my-tasks-primary">
            <section className="my-tasks-section" aria-label="Next Tasks">
              <div className="results-header">
                <h2>
                  Next Tasks
                  <span className="count-pill">{nextCount}</span>
                </h2>
              </div>

              {nextCount === 0 ? (
                <EmptyState
                  title="No suggested tasks available"
                  message="No unstarted tasks currently suggest you as Suggested Assignee."
                />
              ) : (
                <>
                  {queue.readyNext.length > 0 && (
                    <div className="queue-group">
                      <h3 className="queue-group-heading">
                        Ready to start <span className="count-pill">{queue.readyNext.length}</span>
                      </h3>
                      <ol className="task-list queue-list queue-ready">
                        {queue.readyNext.map((task, index) => (
                          <NextTaskRow
                            key={task.id}
                            task={task}
                            tasks={tasks}
                            members={membersById}
                            byId={tasksByIdMap}
                            group="ready"
                            order={index + 1}
                          />
                        ))}
                      </ol>
                    </div>
                  )}
                  {queue.blockedNext.length > 0 && (
                    <div className="queue-group">
                      <h3 className="queue-group-heading">
                        Waiting on dependencies <span className="count-pill">{queue.blockedNext.length}</span>
                      </h3>
                      <ol className="task-list queue-list queue-blocked">
                        {queue.blockedNext.map((task, index) => (
                          <NextTaskRow
                            key={task.id}
                            task={task}
                            tasks={tasks}
                            members={membersById}
                            byId={tasksByIdMap}
                            group="blocked"
                            order={index + 1}
                          />
                        ))}
                      </ol>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>

          <div className="my-tasks-secondary">
            <section className="my-tasks-section" aria-label="In Progress, Blocked &amp; Under Review">
              <div className="results-header">
                <h2>
                  In Progress, Blocked &amp; Under Review
                  <span className="count-pill">{queue.active.length}</span>
                </h2>
              </div>
              {queue.active.length === 0 ? (
                <EmptyState
                  title="No tasks currently in progress, blocked, or under review"
                  message="Start a task from Next Tasks to become its Actual Executor."
                />
              ) : (
                <ul className="task-list">
                  {queue.active.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      members={membersById}
                      allTasks={tasks}
                      tasksById={tasksByIdMap}
                      showDependencyStatus={task.status === 'blocked'}
                      footer={task.status === 'under_review' ? (
                        <div className="queue-footer">
                          <span className="muted small">Submitted — waiting for review</span>
                        </div>
                      ) : task.status === 'blocked' && task.blockedReason ? (
                        <div className="queue-footer">
                          <span className="muted small">Blocked reason: {task.blockedReason}</span>
                        </div>
                      ) : undefined}
                    />
                  ))}
                </ul>
              )}
            </section>

            <section className="my-tasks-section my-tasks-completed" aria-label="Completed Tasks">
              <button
                type="button"
                className="queue-collapse"
                aria-expanded={completedOpen}
                aria-controls="completed-tasks-body"
                onClick={() => setCompletedOpen((open) => !open)}
              >
                <span>
                  Completed Tasks <span className="count-pill">{queue.completed.length}</span>
                </span>
                <ChevronIcon expanded={completedOpen} />
              </button>
              {completedOpen && (
                <div id="completed-tasks-body" className="queue-collapse-body">
                  {queue.completed.length === 0 ? (
                    <EmptyState
                      title="No completed tasks yet"
                      message="Tasks you execute and get approved will appear here."
                    />
                  ) : (
                    <ul className="task-list">
                      {queue.completed.map((task) => (
                        <TaskRow
                          key={task.id}
                          task={task}
                          members={membersById}
                          allTasks={tasks}
                          tasksById={tasksByIdMap}
                        />
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
