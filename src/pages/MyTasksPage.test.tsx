import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider, useSession } from '../context/SessionContext';
import type { Member, Task } from '../types/task';
import { MyTasksPage } from './MyTasksPage';

vi.mock('../lib/supabaseClient', () => ({
  getSupabaseClient: () => null,
  isSupabaseConfigured: () => false,
  getSyntheticEmailDomain: () => '',
  bareUsername: (u: string) => u.trim().toLowerCase(),
  syntheticEmail: (u: string) => `${u.trim().toLowerCase()}@`,
}));

const ME = 'ali';
const OTHER = 'helia';
const THIRD = 'sajjad';

const MEMBERS: Member[] = [
  { id: ME, displayName: 'Ali', isOwner: false },
  { id: OTHER, displayName: 'Helia', isOwner: false },
  { id: THIRD, displayName: 'Sajjad', isOwner: true },
];

function makeTask(overrides: Partial<Task> & { id: string; sortOrder: number; title?: string }): Task {
  return {
    title: `Task ${overrides.id}`,
    description: '',
    expectedOutput: '',
    definitionOfDone: '',
    inputsText: '',
    hardDependencyIds: [],
    conditionalDependencyIds: [],
    conditionalInputsText: '',
    decRefs: [],
    gateText: '',
    collaborationText: '',
    skills: '',
    complexity: 'Low',
    mapRef: '',
    tags: [],
    parentId: overrides.id.split('.').slice(0, -1).join('.'),
    categoryL1: overrides.id.split('.')[0],
    categoryLabel: 'Synthetic',
    effort: { low: 1, mostLikely: 1, high: 1, expected: 1 },
    effortProvisional: false,
    suggestedAssigneeId: null,
    status: 'not_started',
    actualExecutorId: null,
    contributors: [],
    reviewerId: null,
    blockedReason: null,
    telegramRef: null,
    ...overrides,
  };
}

const DONE_DEP = makeTask({ id: '1.1.1.1', sortOrder: 3, status: 'completed', actualExecutorId: OTHER });
const OPEN_DEP = makeTask({ id: '1.1.1.9', sortOrder: 5, status: 'in_progress', actualExecutorId: OTHER, suggestedAssigneeId: THIRD });

const TASKS: Task[] = [
  // Scrambled input order to verify canonical WBS sorting within each group.
  makeTask({ id: '1.1.2.1', sortOrder: 6, title: 'Blocked suggested task', suggestedAssigneeId: ME, hardDependencyIds: ['1.1.1.9'] }),
  makeTask({ id: '1.2.1.1', sortOrder: 9, title: 'Ready follow-up task', suggestedAssigneeId: ME, hardDependencyIds: ['1.1.1.1'] }),
  makeTask({ id: '2.1.1.1', sortOrder: 12, title: 'My active task', suggestedAssigneeId: OTHER, actualExecutorId: ME, status: 'in_progress' }),
  makeTask({ id: '3.1.1.1', sortOrder: 20, title: 'My completed task', suggestedAssigneeId: OTHER, actualExecutorId: ME, status: 'completed', reviewerId: THIRD }),
  makeTask({ id: '4.1.1.1', sortOrder: 25, title: 'Reviewer-only task', suggestedAssigneeId: OTHER, actualExecutorId: THIRD, status: 'under_review', reviewerId: ME }),
  makeTask({ id: '3.1.1.2', sortOrder: 21, title: 'Completed by another', suggestedAssigneeId: ME, actualExecutorId: OTHER, status: 'completed' }),
  makeTask({ id: '2.1.1.2', sortOrder: 13, title: 'My submitted task', suggestedAssigneeId: ME, actualExecutorId: ME, status: 'under_review', reviewerId: OTHER }),
  makeTask({ id: '1.1.1.2', sortOrder: 4, title: 'First ready task', suggestedAssigneeId: ME }),
  makeTask({ id: '4.1.1.2', sortOrder: 26, title: 'Contributor-only task', suggestedAssigneeId: OTHER, actualExecutorId: THIRD, status: 'in_progress', contributors: [ME] }),
  DONE_DEP,
  OPEN_DEP,
];

function PreviewMember({ children }: { children: ReactNode }) {
  const { enterPreview } = useSession();
  useEffect(() => enterPreview(ME), [enterPreview]);
  return <>{children}</>;
}

function renderQueue(tasks: Task[], withDetailRoute = false) {
  return render(
    <SessionProvider>
      <PreviewMember>
        <MemoryRouter initialEntries={['/']}>
          {withDetailRoute ? (
            <Routes>
              <Route path="/" element={<MyTasksPage tasks={tasks} members={MEMBERS} />} />
              <Route path="/tasks/:taskId" element={<div>Task detail reached</div>} />
            </Routes>
          ) : (
            <MyTasksPage tasks={tasks} members={MEMBERS} />
          )}
        </MemoryRouter>
      </PreviewMember>
    </SessionProvider>,
  );
}

function section(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

afterEach(() => cleanup());

describe('MyTasksPage personal work queue', () => {
  it('renders Ready Next Tasks before blocked tasks with order and blocking information', () => {
    renderQueue(TASKS);
    const next = section('Next Tasks');
    const headings = within(next).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual([
      expect.stringContaining('Ready to start'),
      expect.stringContaining('Waiting on dependencies'),
    ]);

    const readyLinks = within(next).getAllByRole('listitem').map((li) => li.querySelector('.task-row-title')?.textContent);
    expect(readyLinks).toEqual([
      'First ready task', 'Ready follow-up task',
      'Blocked suggested task',
    ]);
    const readyList = next.querySelector('.queue-ready') as HTMLElement;
    const blockedList = next.querySelector('.queue-blocked') as HTMLElement;
    expect(within(readyList).getByText('Order 1')).toBeTruthy();
    expect(within(readyList).getByText('Order 2')).toBeTruthy();
    expect(within(blockedList).getByText('Order 1')).toBeTruthy();
    expect(within(next).getByText('Waiting on 1.1.1.9')).toBeTruthy();
    expect(within(next).getByText('0 of 1 hard dependency completed')).toBeTruthy();
    expect(within(next).getByRole('heading', { name: /Ready to start 2/ })).toBeTruthy();
    expect(within(next).getByRole('heading', { name: /Waiting on dependencies 1/ })).toBeTruthy();
  });

  it('shows own In Progress and Under Review tasks, never Completed for submitted work', () => {
    renderQueue(TASKS);
    const active = section('In Progress, Blocked & Under Review');
    const rows = within(active).getAllByRole('listitem');
    expect(rows.map((r) => r.querySelector('.task-row-title')?.textContent)).toEqual([
      'My active task', 'My submitted task',
    ]);
    expect(within(rows[0]).getByText('In Progress')).toBeTruthy();
    expect(within(rows[1]).getByText('Under Review')).toBeTruthy();
    expect(within(rows[1]).getByText('Submitted — waiting for review')).toBeTruthy();
  });

  it('keeps Completed Tasks compact, collapsed by default, and expandable/collapsible', () => {
    renderQueue(TASKS);
    const toggle = screen.getByRole('button', { name: /Completed Tasks/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBe('completed-tasks-body');
    expect(screen.queryByText('My completed task')).toBeNull();

    toggle.focus();
    expect(document.activeElement).toBe(toggle);
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const completed = section('Completed Tasks');
    expect(within(completed).getByText('My completed task')).toBeTruthy();
    expect(within(completed).queryByText('Completed by another')).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('My completed task')).toBeNull();
  });

  it('excludes reviewer-only, contributor-only and other-executor completed tasks with no duplicates', () => {
    renderQueue(TASKS);
    expect(screen.queryByText('Reviewer-only task')).toBeNull();
    expect(screen.queryByText('Contributor-only task')).toBeNull();
    expect(screen.queryByText('Completed by another')).toBeNull();
    expect(screen.queryByText('First ready task')).toBeTruthy();

    const allRows = [...document.querySelectorAll('.my-tasks-page .task-row-title')].map((el) => el.textContent);
    expect(new Set(allRows).size).toBe(allRows.length);
    expect(allRows).toEqual([
      'First ready task', 'Ready follow-up task', 'Blocked suggested task',
      'My active task', 'My submitted task',
    ]);
  });

  it('shows distinct compact empty states for every section without misleading global empty states', () => {
    renderQueue([]);
    expect(within(section('Next Tasks')).getByText('No suggested tasks available')).toBeTruthy();
    expect(within(section('In Progress, Blocked & Under Review')).getByText('No tasks currently in progress, blocked, or under review')).toBeTruthy();
    expect(screen.queryByText('You have no tasks yet')).toBeNull();

    const toggle = screen.getByRole('button', { name: /Completed Tasks/ });
    fireEvent.click(toggle);
    expect(within(section('Completed Tasks')).getByText('No completed tasks yet')).toBeTruthy();
  });

  it('does not show misleading empty states when other sections contain tasks', () => {
    const onlyActive = [makeTask({
      id: '2.1.1.1', sortOrder: 12, suggestedAssigneeId: OTHER,
      actualExecutorId: ME, status: 'in_progress',
    })];
    renderQueue(onlyActive);
    expect(within(section('Next Tasks')).getByText('No suggested tasks available')).toBeTruthy();
    expect(within(section('In Progress, Blocked & Under Review')).getByText('Task 2.1.1.1')).toBeTruthy();
    expect(screen.queryByText('You have no tasks yet')).toBeNull();
  });

  it('recategorizes when task data is refreshed', () => {
    const initial = makeTask({ id: '1.1.1.1', sortOrder: 3, title: 'Refreshable task', suggestedAssigneeId: ME });
    const { rerender } = renderQueue([initial]);
    expect(within(section('Next Tasks')).getByText('Refreshable task')).toBeTruthy();

    const wrap = (tasks: Task[]) => (
      <SessionProvider>
        <PreviewMember>
          <MemoryRouter>
            <MyTasksPage tasks={tasks} members={MEMBERS} />
          </MemoryRouter>
        </PreviewMember>
      </SessionProvider>
    );

    const started = { ...initial, actualExecutorId: ME, status: 'in_progress' as const };
    rerender(wrap([started]));
    expect(within(section('Next Tasks')).queryByText('Refreshable task')).toBeNull();
    expect(within(section('In Progress, Blocked & Under Review')).getByText('Refreshable task')).toBeTruthy();

    const done = { ...started, status: 'completed' as const };
    rerender(wrap([done]));
    expect(within(section('In Progress, Blocked & Under Review')).queryByText('Refreshable task')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Completed Tasks/ }));
    expect(within(section('Completed Tasks')).getByText('Refreshable task')).toBeTruthy();
  });

  it('shows a Blocked owned task under the heading that names Blocked tasks', () => {
    renderQueue([
      makeTask({
        id: '2.1.1.1', sortOrder: 12, title: 'Own blocked task', suggestedAssigneeId: OTHER,
        actualExecutorId: ME, status: 'blocked', blockedReason: 'Waiting on source data',
      }),
    ]);
    const active = section('In Progress, Blocked & Under Review');
    expect(within(active).getByText('Own blocked task')).toBeTruthy();
    expect(within(active).getByText('Blocked')).toBeTruthy();
    expect(within(active).getByText('Blocked reason: Waiting on source data')).toBeTruthy();
    expect(within(active).queryByText('No tasks currently in progress, blocked, or under review')).toBeNull();
  });

  it('navigates to existing task details without changing task actions', () => {
    renderQueue(TASKS, true);
    const link = within(section('Next Tasks')).getByRole('link', { name: 'First ready task' });
    expect(link.getAttribute('href')).toBe('/tasks/1.1.1.2');
    fireEvent.click(link);
    expect(screen.getByText('Task detail reached')).toBeTruthy();
  });
});
