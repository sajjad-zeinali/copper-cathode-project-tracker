import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TaskRepository } from '../data/repository';
import type { Member, Task } from '../types/task';
import { TaskDetailsPage } from './TaskDetailsPage';

const ALI = 'ali-id';
const SAJJAD = 'sajjad-id';
const HELIA = 'helia-id';

const MEMBERS: Member[] = [
  { id: ALI, displayName: 'Ali', isOwner: false },
  { id: HELIA, displayName: 'Helia', isOwner: false },
  { id: SAJJAD, displayName: 'Sajjad', isOwner: true },
];

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: '1.1.1.1', title: 'Confirm identities', description: 'd', expectedOutput: 'o',
    definitionOfDone: 'done', inputsText: 'in', hardDependencyIds: [], conditionalDependencyIds: [],
    conditionalInputsText: '—', decRefs: [], gateText: '—', collaborationText: 'single',
    skills: 's', complexity: 'Low', mapRef: 'M', tags: [], parentId: '1.1.1', categoryL1: '1',
    categoryLabel: 'Project Setup', effort: { low: 1, mostLikely: 1, high: 1, expected: 1 },
    effortProvisional: false, sortOrder: 0, suggestedAssigneeId: SAJJAD,
    status: 'not_started', actualExecutorId: null, contributors: [], reviewerId: null,
    blockedReason: null, telegramRef: null,
    ...overrides,
  };
}

function stubRepository(overrides: Partial<TaskRepository> = {}) {
  const calls: Array<[string, ...unknown[]]> = [];
  const record = (name: string) => async (...args: unknown[]) => { calls.push([name, ...args]); };
  const repo: TaskRepository = {
    listMembers: async () => MEMBERS,
    listNodes: async () => [],
    listTasks: async () => [],
    getTask: async () => undefined,
    getTaskActivity: async () => [],
    getTaskReviews: async () => [],
    startTask: record('startTask'),
    addContributor: record('addContributor'),
    blockTask: record('blockTask'),
    unblockTask: record('unblockTask'),
    releaseTask: record('releaseTask'),
    submitForReview: record('submitForReview'),
    reviewTask: record('reviewTask'),
    setSuggestedAssignee: record('setSuggestedAssignee'),
    ...overrides,
  };
  return { repo, calls };
}

function renderDetails(task: Task, repo: TaskRepository, opts: { userId?: string | null; isOwner?: boolean; canMutate?: boolean; onDataChange?: () => void } = {}) {
  return render(
    <MemoryRouter initialEntries={[`/tasks/${task.id}`]}>
      <Routes>
        <Route
          path="/tasks/:taskId"
          element={(
            <TaskDetailsPage
              tasks={[task]}
              members={MEMBERS}
              repository={repo}
              currentUserId={opts.userId ?? ALI}
              currentIsOwner={opts.isOwner ?? false}
              canMutate={opts.canMutate ?? true}
              onDataChange={opts.onDataChange}
            />
          )}
        />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => cleanup());

describe('TaskDetails lifecycle (stub repository)', () => {
  it('starts a task and refreshes data', async () => {
    const { repo, calls } = stubRepository();
    const onDataChange = vi.fn(async () => undefined);
    renderDetails(makeTask({}), repo, { onDataChange });
    fireEvent.click(screen.getByRole('button', { name: 'Start task' }));
    expect(await screen.findByText('Task started. You are the Actual Executor.')).toBeTruthy();
    expect(calls).toContainEqual(['startTask', '1.1.1.1']);
    expect(onDataChange).toHaveBeenCalled();
  });

  it('adds a contributor and blocks with a reason (executor)', async () => {
    const { repo, calls } = stubRepository();
    renderDetails(makeTask({ status: 'in_progress', actualExecutorId: ALI }), repo);
    fireEvent.change(screen.getByLabelText('Add contributor'), { target: { value: HELIA } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Contributor added.')).toBeTruthy();
    expect(calls).toContainEqual(['addContributor', '1.1.1.1', HELIA]);

    fireEvent.change(screen.getByLabelText('Block reason'), { target: { value: 'waiting on input' } });
    fireEvent.click(screen.getByRole('button', { name: 'Block' }));
    expect(await screen.findByText('Task blocked.')).toBeTruthy();
    expect(calls).toContainEqual(['blockTask', '1.1.1.1', 'waiting on input']);
  });

  it('disables block/submit for non-executors (server still enforces)', async () => {
    const { repo } = stubRepository();
    renderDetails(makeTask({ status: 'in_progress', actualExecutorId: SAJJAD }), repo, { userId: ALI });
    expect((screen.getByRole('button', { name: 'Submit for review' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText('Executor only.').length).toBeGreaterThan(0);
  });

  it('submits with an optional Telegram reference', async () => {
    const { repo, calls } = stubRepository();
    renderDetails(makeTask({ status: 'in_progress', actualExecutorId: ALI }), repo);
    fireEvent.change(screen.getByLabelText(/Telegram reference/), { target: { value: 'https://t.me/copper/9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }));
    expect(await screen.findByText('Submitted for review.')).toBeTruthy();
    expect(calls).toContainEqual(['submitForReview', '1.1.1.1', 'https://t.me/copper/9']);
  });

  it('rejection requires notes; approval surfaces the server dep-gate error', async () => {
    const { repo, calls } = stubRepository({
      reviewTask: async (taskId, decision) => {
        calls.push(['reviewTask', taskId, decision]);
        if (decision === 'approved') throw new Error('approval blocked: direct hard dependencies are not all Completed');
      },
    });
    renderDetails(
      makeTask({ status: 'under_review', actualExecutorId: SAJJAD }),
      repo,
      { userId: ALI },
    );
    expect((screen.getByRole('button', { name: 'Reject' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText('Required when rejecting'), { target: { value: 'needs sources' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(await screen.findByText('Task rejected and returned to In Progress.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText(/approval blocked/)).toBeTruthy();
  });

  it('owner can edit Suggested Assignee; non-owner cannot', async () => {
    const owner = stubRepository();
    const view = renderDetails(makeTask({}), owner.repo, { userId: SAJJAD, isOwner: true });
    fireEvent.change(screen.getByLabelText('Suggested Assignee'), { target: { value: ALI } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Suggested Assignee updated.')).toBeTruthy();
    expect(owner.calls).toContainEqual(['setSuggestedAssignee', '1.1.1.1', ALI]);
    view.unmount();

    const member = stubRepository();
    renderDetails(makeTask({}), member.repo, { userId: ALI, isOwner: false });
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.getByText(/Only the project owner \(Sajjad\) may change/)).toBeTruthy();
  });

  it('preview mode disables mutations', async () => {
    const { repo } = stubRepository();
    renderDetails(makeTask({}), repo, { canMutate: false, userId: null });
    expect((screen.getByRole('button', { name: 'Start task' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Read-only local preview/)).toBeTruthy();
  });
});
