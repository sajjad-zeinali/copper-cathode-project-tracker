import { useCallback, useMemo } from 'react';
import { NO_ACTUAL_EXECUTOR } from '../lib/taskUtils';
import { TASK_STATUSES, TASK_STATUS_LABELS, type Member, type Task, type TaskFilter } from '../types/task';
import { SearchIcon } from './icons';

/**
 * Search + AND-combined filters for task lists.
 * Actual Executor filter includes the "Not started" (no executor) option distinct
 * from any named member and distinct from Suggested Assignee.
 */
export function FilterBar({
  filter,
  onChange,
  tasks,
  members,
}: {
  filter: TaskFilter;
  onChange: (filter: TaskFilter) => void;
  tasks: Task[];
  members: Member[];
}) {
  const categories = useMemo(
    () => [...new Map(tasks.map((t) => [t.categoryL1, t.categoryLabel])).entries()]
      .sort(([a], [b]) => Number(a) - Number(b)),
    [tasks],
  );

  const set = useCallback(
    (patch: Partial<TaskFilter>) => onChange({ ...filter, ...patch }),
    [filter, onChange],
  );

  return (
    <section className="filter-bar" aria-label="Search and filter tasks">
      <label className="filter-search">
        <span className="visually-hidden">Search by task ID or title</span>
        <SearchIcon />
        <input
          type="search"
          value={filter.query}
          placeholder="Search by task ID or title…"
          onChange={(e) => set({ query: e.target.value })}
        />
      </label>

      <label className="filter-field">
        <span>WBS category</span>
        <select
          value={filter.categoryL1 ?? ''}
          onChange={(e) => set({ categoryL1: e.target.value || null })}
        >
          <option value="">All categories</option>
          {categories.map(([id, label]) => (
            <option key={id} value={id}>{id}.0 — {label}</option>
          ))}
        </select>
      </label>

      <label className="filter-field">
        <span>Status</span>
        <select
          value={filter.status ?? ''}
          onChange={(e) => set({ status: (e.target.value || null) as TaskFilter['status'] })}
        >
          <option value="">All statuses</option>
          {TASK_STATUSES.map((s) => (
            <option key={s} value={s}>{TASK_STATUS_LABELS[s]}</option>
          ))}
        </select>
      </label>

      <label className="filter-field">
        <span>Suggested Assignee</span>
        <select
          value={filter.suggestedAssigneeId ?? ''}
          onChange={(e) => set({ suggestedAssigneeId: e.target.value || null })}
        >
          <option value="">Anyone</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>{m.displayName}</option>
          ))}
        </select>
      </label>

      <label className="filter-field">
        <span>Actual Executor</span>
        <select
          value={filter.actualExecutorId ?? ''}
          onChange={(e) => set({ actualExecutorId: e.target.value || null })}
        >
          <option value="">Anyone</option>
          <option value={NO_ACTUAL_EXECUTOR}>Not started</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>{m.displayName}</option>
          ))}
        </select>
      </label>
    </section>
  );
}

export const EMPTY_TASK_FILTER: TaskFilter = {
  query: '',
  categoryL1: null,
  status: null,
  suggestedAssigneeId: null,
  actualExecutorId: null,
};

export function isFilterActive(filter: TaskFilter): boolean {
  return Boolean(
    filter.query.trim() || filter.categoryL1 || filter.status ||
    filter.suggestedAssigneeId || filter.actualExecutorId,
  );
}
