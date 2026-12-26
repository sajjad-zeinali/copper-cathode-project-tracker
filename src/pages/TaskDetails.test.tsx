import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TaskRepository } from '../data/repository';
import type { ActivityEntry, Member, Task, WbsNode } from '../types/task';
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
    undoStart: record('undoStart'),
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

function renderDetails(task: Task, repo: TaskRepository, opts: { userId?: string | null; isOwner?: boolean; canMutate?: boolean; onDataChange?: () => void; allTasks?: Task[]; nodes?: WbsNode[] } = {}) {
  return render(
    <MemoryRouter initialEntries={[`/tasks/${task.id}`]}>
      <Routes>
        <Route
          path="/tasks/:taskId"
          element={(
            <TaskDetailsPage
              tasks={opts.allTasks ?? [task]}
              members={MEMBERS}
              nodes={opts.nodes ?? []}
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

/** Two-task harness with navigation buttons, for cross-task state tests. */
function renderHarness(tasks: Task[], repo: TaskRepository, opts: { userId?: string | null; isOwner?: boolean } = {}) {
  function Harness() {
    const navigate = useNavigate();
    return (
      <>
        <button type="button" onClick={() => navigate(`/tasks/${tasks[0].id}`)}>Go first</button>
        <button type="button" onClick={() => navigate(`/tasks/${tasks[1].id}`)}>Go second</button>
        <TaskDetailsPage
          tasks={tasks}
          members={MEMBERS}
          repository={repo}
          currentUserId={opts.userId ?? ALI}
          currentIsOwner={opts.isOwner ?? false}
          canMutate
        />
      </>
    );
  }
  return render(
    <MemoryRouter initialEntries={[`/tasks/${tasks[0].id}`]}>
      <Routes>
        <Route path="/tasks/:taskId" element={<Harness />} />
      </Routes>
    </MemoryRouter>,
  );
}

function startedEntry(taskId: string, actorId: string, id = 1): ActivityEntry {
  return {
    id,
    taskId,
    actorId,
    eventType: 'started',
    details: null,
    payload: { actual_executor_id: actorId },
    createdAt: '2026-01-01T00:00:00Z',
  };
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
    expect(screen.getByText(/Only the project owner can change/)).toBeTruthy();
  });

  it('preview mode disables mutations', async () => {
    const { repo } = stubRepository();
    renderDetails(makeTask({}), repo, { canMutate: false, userId: null });
    expect((screen.getByRole('button', { name: 'Start task' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Read-only local preview/)).toBeTruthy();
  });

  it('offers Copy AI Prompt using the current user (not Suggested Assignee) without affecting lifecycle actions or network calls', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { repo, calls } = stubRepository();
    const nodes: WbsNode[] = [
      { id: '1.0', title: 'Project Setup and Coordination', level: 'L1', parentId: null, sortOrder: 0 },
      { id: '1.1.1.1', title: 'Confirm identities', level: 'L4', parentId: '1.0', sortOrder: 1 },
    ];
    renderDetails(
      makeTask({ suggestedAssigneeId: SAJJAD }),
      repo,
      { userId: ALI, nodes },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Copy AI prompt for this task' }));
    expect(await screen.findByText('AI prompt copied')).toBeTruthy();
    const copied = String(writeText.mock.calls[0][0]);
    expect(copied).toContain('Requester:** Ali');
    expect(copied).not.toContain('Requester:** Sajjad');
    expect(copied).toContain('Task:** 1.1.1.1 — Confirm identities');
    expect(copied).toContain('Pre-feasibility study (PFS) of cathode-grade copper');
    expect(copied).toContain('WBS path:** 1.0 Project Setup and Coordination → 1.1.1.1 Confirm identities');
    expect(copied).toContain('1 h expected');
    expect(copied).toContain('Report coverage (mapRef):** M');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Start task' })).toBeTruthy();
    fetchSpy.mockRestore();
  });

  it('does not show the previous task history after navigating away mid-load', async () => {
    let resolveActivity!: (entries: ActivityEntry[]) => void;
    const pending = new Promise<ActivityEntry[]>((res) => {
      resolveActivity = res;
    });
    const { repo } = stubRepository({
      getTaskActivity: async (taskId) => (taskId === '1.1.1.1' ? pending : []),
      getTaskReviews: async () => [],
    });
    const taskA = makeTask({ id: '1.1.1.1', title: 'Task A' });
    const taskB = makeTask({ id: '1.1.1.2', title: 'Task B' });
    renderHarness([taskA, taskB], repo);

    expect(await screen.findByRole('heading', { name: 'Task A' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Go second' }));
    expect(await screen.findByRole('heading', { name: 'Task B' })).toBeTruthy();
    expect(await screen.findByText(/No activity yet/)).toBeTruthy();

    // Task A's slow history load resolves late; it must not overwrite B.
    await act(async () => {
      resolveActivity([
        { ...startedEntry('1.1.1.1', ALI), details: 'A-history-marker' },
      ]);
    });
    expect(screen.queryByText(/A-history-marker/)).toBeNull();
  });

  it('shows each task own Suggested Assignee after navigating between tasks', async () => {
    const { repo } = stubRepository();
    const taskA = makeTask({ id: '1.1.1.1', title: 'Task A', suggestedAssigneeId: SAJJAD });
    const taskB = makeTask({ id: '1.1.1.2', title: 'Task B', suggestedAssigneeId: HELIA });
    renderHarness([taskA, taskB], repo, { userId: SAJJAD, isOwner: true });

    await screen.findByRole('heading', { name: 'Task A' });
    const selectA = screen.getByLabelText('Suggested Assignee') as HTMLSelectElement;
    expect(selectA.value).toBe(SAJJAD);
    fireEvent.change(selectA, { target: { value: ALI } }); // unsaved edit on A

    fireEvent.click(screen.getByRole('button', { name: 'Go second' }));
    await screen.findByRole('heading', { name: 'Task B' });
    const selectB = screen.getByLabelText('Suggested Assignee') as HTMLSelectElement;
    expect(selectB.value).toBe(HELIA);
  });

  it('renders the not-found state for a malformed task ID instead of crashing', async () => {
    const { repo } = stubRepository();
    render(
      <MemoryRouter initialEntries={['/tasks/%25E0%25A4%25A']}>
        <Routes>
          <Route
            path="/tasks/:taskId"
            element={<TaskDetailsPage tasks={[makeTask({})]} members={MEMBERS} repository={repo} />}
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { name: 'Task not found' })).toBeTruthy();
  });

  it('disables review buttons for the executor and explains why', async () => {
    const { repo } = stubRepository();
    renderDetails(makeTask({ status: 'under_review', actualExecutorId: ALI }), repo, { userId: ALI });
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Reject' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/You cannot review this task: You are the Actual Executor/)).toBeTruthy();
  });

  it('blocks Approve (not Reject) while a hard dependency is incomplete', async () => {
    const { repo } = stubRepository();
    const dep = makeTask({ id: '9.9.9.9', title: 'Dependency task', status: 'not_started' });
    const main = makeTask({ status: 'under_review', actualExecutorId: SAJJAD, hardDependencyIds: ['9.9.9.9'] });
    renderDetails(main, repo, { userId: ALI, allTasks: [dep, main] });
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText('Required when rejecting'), { target: { value: 'needs work' } });
    expect((screen.getByRole('button', { name: 'Reject' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText(/Approval is blocked until every direct hard dependency/)).toBeTruthy();
  });

  it('excludes existing contributors (and the executor) from the add-contributor options', async () => {
    const { repo } = stubRepository();
    renderDetails(
      makeTask({ status: 'in_progress', actualExecutorId: ALI, contributors: [SAJJAD] }),
      repo,
    );
    const select = screen.getByLabelText('Add contributor') as HTMLSelectElement;
    const values = [...select.options].map((o) => o.value);
    expect(values).not.toContain(SAJJAD);
    expect(values).not.toContain(ALI);
    expect(values).toContain(HELIA);
  });

  it('disables Suggested Assignee Save until the value changes', async () => {
    const { repo } = stubRepository();
    renderDetails(makeTask({}), repo, { userId: SAJJAD, isOwner: true });
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Suggested Assignee'), { target: { value: ALI } });
    expect(save.disabled).toBe(false);
  });

  it('undoes an accidental start through the undo RPC', async () => {
    const { repo, calls } = stubRepository({
      getTaskActivity: async () => [startedEntry('1.1.1.1', ALI)],
    });
    renderDetails(makeTask({ status: 'in_progress', actualExecutorId: ALI }), repo, { userId: ALI });

    fireEvent.click(await screen.findByRole('button', { name: 'Undo Start' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));

    expect(await screen.findByText('Start undone. Task returned to Not Started.')).toBeTruthy();
    expect(calls).toContainEqual(['undoStart', '1.1.1.1']);
  });

  it('does not offer Undo Start to a non-executor', async () => {
    const { repo } = stubRepository({
      getTaskActivity: async () => [startedEntry('1.1.1.1', SAJJAD)],
    });
    renderDetails(makeTask({ status: 'in_progress', actualExecutorId: SAJJAD }), repo, { userId: ALI });
    expect(await screen.findByText('Started')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Undo Start' })).toBeNull();
  });

  it('does not offer Undo Start after the task has progressed', async () => {
    const { repo } = stubRepository({
      getTaskActivity: async () => [
        startedEntry('1.1.1.1', ALI),
        {
          id: 2, taskId: '1.1.1.1', actorId: ALI, eventType: 'contributor_added',
          details: null, payload: { contributor_id: HELIA }, createdAt: '2026-01-01T01:00:00Z',
        },
      ],
    });
    renderDetails(
      makeTask({ status: 'in_progress', actualExecutorId: ALI, contributors: [HELIA] }),
      repo,
      { userId: ALI },
    );
    expect(await screen.findByText('Contributor added')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Undo Start' })).toBeNull();
    expect(screen.getByText(/Undo Start is no longer available after other activity/)).toBeTruthy();
  });

  it('surfaces the server refusal on a repeated undo request', async () => {
    let undoCalls = 0;
    const { repo } = stubRepository({
      getTaskActivity: async () => [startedEntry('1.1.1.1', ALI)],
      undoStart: async () => {
        undoCalls += 1;
        if (undoCalls > 1) {
          throw new Error('only an In Progress task can have its start undone (status not_started)');
        }
      },
    });
    renderDetails(makeTask({ status: 'in_progress', actualExecutorId: ALI }), repo, { userId: ALI });

    fireEvent.click(await screen.findByRole('button', { name: 'Undo Start' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));
    expect(await screen.findByText('Start undone. Task returned to Not Started.')).toBeTruthy();

    fireEvent.click(await screen.findByRole('button', { name: 'Undo Start' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));
    expect(await screen.findByText(/only an In Progress task can have its start undone/)).toBeTruthy();
  });

  it('offers only self-add to a non-executor (mirroring add_contributor)', async () => {
    const { repo, calls } = stubRepository();
    renderDetails(
      makeTask({ status: 'in_progress', actualExecutorId: SAJJAD }),
      repo,
      { userId: ALI },
    );
    const select = screen.getByLabelText('Add contributor') as HTMLSelectElement;
    const options = [...select.options].map((o) => o.value).filter(Boolean);
    expect(options).toEqual([ALI]);
    expect(screen.getByText(/You can add yourself as a contributor/)).toBeTruthy();

    fireEvent.change(select, { target: { value: ALI } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Contributor added.')).toBeTruthy();
    expect(calls).toContainEqual(['addContributor', '1.1.1.1', ALI]);
  });

  it('validates the Telegram reference against the server rule before submitting', async () => {
    const { repo, calls } = stubRepository();
    renderDetails(
      makeTask({ status: 'in_progress', actualExecutorId: ALI }),
      repo,
      { userId: ALI },
    );
    const input = screen.getByLabelText(/Telegram reference/);
    const submit = screen.getByRole('button', { name: 'Submit for review' }) as HTMLButtonElement;

    fireEvent.change(input, { target: { value: 'https://example.com/not-telegram' } });
    expect(submit.disabled).toBe(true);
    expect(screen.getByText(/Use a https:\/\/t\.me\/… link/)).toBeTruthy();

    fireEvent.change(input, { target: { value: 'https://t.me/copper/9' } });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    expect(await screen.findByText('Submitted for review.')).toBeTruthy();
    expect(calls).toContainEqual(['submitForReview', '1.1.1.1', 'https://t.me/copper/9']);
  });

  it('clears lifecycle form fields after a successful action', async () => {
    const { repo } = stubRepository();
    renderDetails(
      makeTask({ status: 'in_progress', actualExecutorId: ALI }),
      repo,
      { userId: ALI },
    );
    const reason = screen.getByLabelText('Block reason') as HTMLInputElement;
    fireEvent.change(reason, { target: { value: 'waiting on input' } });
    fireEvent.click(screen.getByRole('button', { name: 'Block' }));
    expect(await screen.findByText('Task blocked.')).toBeTruthy();
    // Status stays In Progress in this stub; the input must still be cleared.
    expect(reason.value).toBe('');
  });

  it('only renders links for approved Telegram URLs', async () => {
    const { repo } = stubRepository({
      getTaskReviews: async () => [
        {
          id: 7, taskId: '1.1.1.1', reviewerId: SAJJAD, decision: 'rejected',
          notes: 'needs work', telegramRefAtReview: 'javascript:alert(1)',
          cycleNo: 1, createdAt: '2026-01-01T00:00:00Z',
        },
      ],
    });
    renderDetails(makeTask({ telegramRef: 'javascript:alert(1)' }), repo);
    expect(await screen.findByText(/needs work/)).toBeTruthy();
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
    expect(screen.getAllByText('javascript:alert(1)').length).toBe(2);
  });
});
