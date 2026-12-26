import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Member, Task, WbsNode } from '../types/task';
import { CopyAiPromptButton } from './CopyAiPromptButton';

const ALI: Member = { id: 'ali-id', displayName: 'Ali', isOwner: false };
const SAJJAD: Member = { id: 'sajjad-id', displayName: 'Sajjad', isOwner: true };
const MEMBERS = [ALI, SAJJAD];
const NODES: WbsNode[] = [
  { id: '1.0', title: 'Project Setup and Coordination', level: 'L1', parentId: null, sortOrder: 0 },
  { id: '1.1.1', title: 'Team confirmation and role functions', level: 'L3', parentId: '1.0', sortOrder: 1 },
  { id: '1.1.1.1', title: 'Confirm identities', level: 'L4', parentId: '1.1.1', sortOrder: 2 },
];

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: '1.1.1.1', title: 'Confirm identities', description: 'd', expectedOutput: 'o',
    definitionOfDone: 'done', inputsText: 'in', hardDependencyIds: [], conditionalDependencyIds: [],
    conditionalInputsText: '—', decRefs: [], gateText: '—', collaborationText: 'single',
    skills: 's', complexity: 'Low', mapRef: 'M', tags: [], parentId: '1.1.1', categoryL1: '1',
    categoryLabel: 'Project Setup', effort: { low: 1, mostLikely: 1, high: 1, expected: 1 },
    effortProvisional: false, sortOrder: 0, suggestedAssigneeId: SAJJAD.id,
    status: 'not_started', actualExecutorId: null, contributors: [], reviewerId: null,
    blockedReason: null, telegramRef: null,
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('CopyAiPromptButton', () => {
  it('copies the contextual prompt and shows confirmation without network requests', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const task = makeTask();
    render(
      <CopyAiPromptButton task={task} currentUser={ALI} allTasks={[task]} members={MEMBERS} nodes={NODES} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Copy AI prompt for this task' }));
    expect(await screen.findByText('AI prompt copied')).toBeTruthy();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    const copied = String(writeText.mock.calls[0][0]);
    expect(copied).toContain('Requester:** Ali');
    expect(copied).toContain('Task:** 1.1.1.1 — Confirm identities');
    expect(copied).toContain('Pre-feasibility study (PFS) of cathode-grade copper');
    expect(copied).toContain('WBS path:** 1.0 Project Setup and Coordination → 1.1.1 Team confirmation and role functions → 1.1.1.1 Confirm identities');
    expect(copied).not.toContain('## Direct dependencies');
  });

  it('falls back to a selectable textarea when clipboard copy fails', async () => {
    const writeText = vi.fn(async () => { throw new Error('blocked'); });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const task = makeTask();
    render(
      <CopyAiPromptButton task={task} currentUser={ALI} allTasks={[task]} members={MEMBERS} nodes={NODES} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Copy AI prompt for this task' }));
    const area = await screen.findByLabelText(/Clipboard copy was blocked/);
    expect((area as HTMLTextAreaElement).value).toContain('Task:** 1.1.1.1 — Confirm identities');
    expect((area as HTMLTextAreaElement).value).toContain('Evidence and data quality');
    expect(screen.queryByText('AI prompt copied')).toBeNull();
  });
});
