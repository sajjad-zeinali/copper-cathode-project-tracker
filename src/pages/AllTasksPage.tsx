import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FilterBar, EMPTY_TASK_FILTER, isFilterActive } from '../components/FilterBar';
import { TaskRow } from '../components/TaskRow';
import { ChevronIcon } from '../components/icons';
import { ActualExecutor, EffortDisplay, EmptyState, StatusBadge, SuggestedAssignee, TaskIdWithCopy } from '../components/ui';
import { filterTasks, formatHours } from '../lib/taskUtils';
import { buildWbsTree, type WbsTreeNode } from '../lib/wbsTree';
import type { Member, Task, TaskFilter, WbsNode } from '../types/task';

function TreeLeaf({ task, members }: { task: Task; members: Map<string, Member> }) {
  return (
    <div className="tree-leaf">
      <TaskIdWithCopy taskId={task.id} withCopy={false} />
      <Link className="tree-leaf-title" to={`/tasks/${encodeURIComponent(task.id)}`}>{task.title}</Link>
      <span className="tree-leaf-meta">
        <StatusBadge status={task.status} />
        <EffortDisplay task={task} />
        <SuggestedAssignee task={task} members={members} />
        <ActualExecutor task={task} members={members} />
      </span>
    </div>
  );
}

function TreeNodeView({
  entry,
  members,
  expanded,
  onToggle,
}: {
  entry: WbsTreeNode;
  members: Map<string, Member>;
  expanded: Set<string>;
  onToggle: (id: string) => void;
}) {
  const { node, children } = entry;
  if (node.level === 'L4' && entry.task) {
    return (
      <li className="tree-item tree-task">
        <TreeLeaf task={entry.task} members={members} />
      </li>
    );
  }
  const isOpen = expanded.has(node.id);
  return (
    <li className="tree-item">
      <div className="tree-node-row">
        <button
          type="button"
          className="icon-button tree-toggle"
          onClick={() => onToggle(node.id)}
          aria-expanded={isOpen}
          aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${node.id} ${node.title}`}
        >
          <ChevronIcon expanded={isOpen} />
        </button>
        <code className="tree-node-id">{node.id}</code>
        <span className="tree-node-title">{node.title}</span>
        <span className="tree-rollup">{entry.taskCount} tasks · {formatHours(entry.expectedHours)}h</span>
      </div>
      {isOpen && children.length > 0 && (
        <ul className="tree-children">
          {children.map((child) => (
            <TreeNodeView
              key={child.node.id}
              entry={child}
              members={members}
              expanded={expanded}
              onToggle={onToggle}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function AllTasksPage({
  tasks,
  nodes,
  members,
}: {
  tasks: Task[];
  nodes: WbsNode[];
  members: Member[];
}) {
  const [filter, setFilter] = useState<TaskFilter>(EMPTY_TASK_FILTER);
  const membersById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const filtered = useMemo(() => filterTasks(tasks, filter), [tasks, filter]);
  const active = isFilterActive(filter);
  // The tree is only rendered when no filter is active — avoid building it on
  // every keystroke while searching or filtering.
  const tree = useMemo(() => (active ? [] : buildWbsTree(nodes, tasks)), [active, nodes, tasks]);

  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(tree.filter((r) => r.node.level === 'L1').map((r) => r.node.id)),
  );
  const toggle = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const expandAll = useCallback(
    () => setExpanded(new Set(nodes.filter((n) => n.level !== 'L4').map((n) => n.id))),
    [nodes],
  );
  const collapseAll = useCallback(() => setExpanded(new Set()), []);

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>All Tasks</h1>
          <p className="page-subtitle">{tasks.length} tasks</p>
        </div>
      </header>

      <FilterBar filter={filter} onChange={setFilter} tasks={tasks} members={members} />

      {active ? (
        <section aria-labelledby="results-heading">
          <div className="results-header">
            <h2 id="results-heading">{filtered.length} matching {filtered.length === 1 ? 'task' : 'tasks'}</h2>
            <button type="button" className="button button-secondary button-small" onClick={() => setFilter(EMPTY_TASK_FILTER)}>
              Clear filters
            </button>
          </div>
          {filtered.length === 0 ? (
            <EmptyState
              title="No tasks match these filters"
              message="Try a different search, or clear a filter."
            />
          ) : (
            <ul className="task-list">
              {filtered.map((t) => (
                <TaskRow key={t.id} task={t} members={membersById} allTasks={tasks} />
              ))}
            </ul>
          )}
        </section>
      ) : (
        <section aria-labelledby="tree-heading">
          <div className="results-header">
            <h2 id="tree-heading">WBS tree</h2>
            <span className="tree-actions">
              <button type="button" className="button button-secondary button-small" onClick={expandAll}>Expand all</button>
              <button type="button" className="button button-secondary button-small" onClick={collapseAll}>Collapse all</button>
            </span>
          </div>
          <ul className="tree-root">
            {tree.map((entry) => (
              <TreeNodeView
                key={entry.node.id}
                entry={entry}
                members={membersById}
                expanded={expanded}
                onToggle={toggle}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
