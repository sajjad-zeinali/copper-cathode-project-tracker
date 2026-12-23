import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Member, Task } from '../types/task';
import { CopyAiPromptButton } from './CopyAiPromptButton';

const ALI: Member = { id: 'ali-id', displayName: 'Ali', isOwner: false };

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: '1.1.1.1', title: 'Confirm identities', description: 'd', expectedOutput: 'o',
    definitionOfDone: 'done', inputsText: 'in', hardDependencyIds: [], conditionalDependencyIds: [],
    conditionalInputsText: '—', decRefs: [], gateText: '—', collaborationText: 'single',
    skills: 's', complexity: 'Low', mapRef: 'M', tags: [], parentId: '1.1.1', categoryL1: '1',
    categoryLabel: 'Project Setup', effort: { low: 1, mostLikely: 1, high: 1, expected: 1 },
    effortProvisional: false, sortOrder: 0, suggestedAssigneeId: 'sajjad-id',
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
  it('copies the generated prompt and shows confirmation', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const task = makeTask();
    render(<CopyAiPromptButton task={task} currentUser={ALI} allTasks={[task]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy AI prompt for this task' }));
    expect(await screen.findByText('AI prompt copied')).toBeTruthy();
    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = String(writeText.mock.calls[0][0]);
    expect(copied).toContain('Team member asking for help: Ali');
    expect(copied).toContain('Task ID: 1.1.1.1');
    expect(copied).not.toContain('### Dependencies');
  });

  it('falls back to a selectable textarea when clipboard copy fails', async () => {
    const writeText = vi.fn(async () => { throw new Error('blocked'); });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const task = makeTask();
    render(<CopyAiPromptButton task={task} currentUser={ALI} allTasks={[task]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy AI prompt for this task' }));
    const area = await screen.findByLabelText(/Clipboard copy was blocked/);
    expect((area as HTMLTextAreaElement).value).toContain('Task ID: 1.1.1.1');
    expect(screen.queryByText('AI prompt copied')).toBeNull();
  });
});
