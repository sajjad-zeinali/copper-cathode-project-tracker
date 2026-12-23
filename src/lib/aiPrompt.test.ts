import { describe, expect, it } from 'vitest';
import type { Member, Task } from '../types/task';
import { buildAiPrompt } from './aiPrompt';

const SAJJAD: Member = { id: 'sajjad-id', username: 'sajjad', displayName: 'Sajjad', isOwner: true };
const ALI: Member = { id: 'ali-id', username: 'ali', displayName: 'Ali', isOwner: false };

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: '6.2.2.2',
    title: 'Integrate Chapter 4',
    description: 'Assemble the Chapter 4 draft.\nSecond line with "quotes" & symbols.',
    expectedOutput: 'Ch. 4 integrated draft.',
    definitionOfDone: 'Checklist passed; values verified.',
    inputsText: 'Prerequisite outputs: 5.2.2.1',
    hardDependencyIds: [],
    conditionalDependencyIds: [],
    conditionalInputsText: '—',
    decRefs: ['DEC-08'],
    gateText: '—',
    collaborationText: 'Single-executor task; subject to review.',
    skills: 'report integration',
    complexity: 'Medium',
    mapRef: 'FIN-01',
    tags: [],
    parentId: '6.2.2',
    categoryL1: '6',
    categoryLabel: 'Final Report Preparation',
    effort: { low: 3, mostLikely: 4, high: 5, expected: 4 },
    effortProvisional: false,
    sortOrder: 0,
    suggestedAssigneeId: SAJJAD.id,
    status: 'not_started',
    actualExecutorId: null,
    contributors: [],
    reviewerId: null,
    blockedReason: null,
    telegramRef: 'https://t.me/secret-group-link',
    ...overrides,
  };
}

describe('buildAiPrompt', () => {
  it('uses the current user, not the Suggested Assignee, and includes core task fields', () => {
    const prompt = buildAiPrompt({ task: makeTask(), currentUser: ALI, allTasks: [makeTask()] });
    expect(prompt).toContain('Team member asking for help: Ali');
    expect(prompt).not.toContain('Team member asking for help: Sajjad');
    expect(prompt).toContain('Task ID: 6.2.2.2');
    expect(prompt).toContain('Task title: Integrate Chapter 4');
    expect(prompt).toContain('Assemble the Chapter 4 draft.\nSecond line with "quotes" & symbols.');
    expect(prompt).toContain('Ch. 4 integrated draft.');
    expect(prompt).toContain('Checklist passed; values verified.');
    expect(prompt).toContain('Prerequisite outputs: 5.2.2.1');
    expect(prompt).toContain('Single-executor task; subject to review.');
    expect(prompt).toContain('Status: Not Started');
  });

  it('includes hard and conditional dependency details with status and the Telegram caveat', () => {
    const hard = makeTask({
      id: '5.2.2.1', title: 'Assemble cash-flow table', status: 'completed',
      description: 'Build the table.', expectedOutput: 'Cash-flow table.',
    });
    const incompleteHard = makeTask({
      id: '5.3.1.1', title: 'Calculate NPV', status: 'in_progress',
      description: 'Discount the flows.', expectedOutput: 'NPV value.',
    });
    const conditional = makeTask({
      id: '5.7.2.1', title: 'Present sensitivity findings', status: 'not_started',
      description: 'Sensitivity chapter.', expectedOutput: 'Sensitivity section.',
    });
    const task = makeTask({
      hardDependencyIds: ['5.2.2.1', '5.3.1.1'],
      conditionalDependencyIds: ['5.7.2.1'],
    });
    const prompt = buildAiPrompt({ task, currentUser: ALI, allTasks: [task, hard, incompleteHard, conditional] });
    expect(prompt).toContain('**5.2.2.1 — Assemble cash-flow table**');
    expect(prompt).toContain('Hard dependency — must be Completed before this task can be approved');
    expect(prompt).toContain('Status: Completed');
    expect(prompt).toContain('Expected output: Cash-flow table.');
    expect(prompt).toContain('**5.3.1.1 — Calculate NPV**');
    expect(prompt).toContain('Status: In Progress (incomplete)');
    expect(prompt).toContain('Conditional dependency — not blocking');
    expect(prompt).toContain('does not store submitted deliverables');
    expect(prompt).toContain('ask me for the actual upstream deliverable');
  });

  it('renders no dependency section when the task has no dependencies', () => {
    const prompt = buildAiPrompt({ task: makeTask(), currentUser: ALI, allTasks: [makeTask()] });
    expect(prompt).not.toContain('### Dependencies');
  });

  it('handles an unknown dependency ID without inventing details', () => {
    const task = makeTask({ hardDependencyIds: ['9.9.9.9'] });
    const prompt = buildAiPrompt({ task, currentUser: ALI, allTasks: [task] });
    expect(prompt).toContain('**9.9.9.9**');
    expect(prompt).toContain('Details unavailable in this prompt');
    expect(prompt).not.toContain('Unknown task');
  });

  it('omits missing optional fields and flags a missing Definition of Done without inventing criteria', () => {
    const task = makeTask({
      definitionOfDone: '—',
      inputsText: '',
      collaborationText: '—',
      skills: '—',
      gateText: '—',
      conditionalInputsText: '—',
    });
    const prompt = buildAiPrompt({ task, currentUser: ALI, allTasks: [task] });
    expect(prompt).toContain('### Definition of Done\n\nNot recorded in the task system. Do not invent acceptance criteria');
    expect(prompt).not.toContain('### Inputs and resources');
    expect(prompt).not.toContain('### Collaboration requirements');
    expect(prompt).not.toContain('Skills involved');
    expect(prompt).not.toContain('### Decision gates');
  });

  it('flags missing description/expected output instead of rendering placeholders', () => {
    const task = makeTask({ description: '  ', expectedOutput: '—' });
    const prompt = buildAiPrompt({ task, currentUser: ALI, allTasks: [task] });
    expect(prompt).toContain('Not recorded. Ask me what this task involves');
    expect(prompt).toContain('Not recorded. Ask me what deliverable is expected');
  });

  it('never leaks undefined/null tokens, usernames, credentials, or unrelated internals', () => {
    const task = makeTask({ hardDependencyIds: ['5.2.2.1'] });
    const dep = makeTask({ id: '5.2.2.1', title: 'Dep', description: undefined as unknown as string });
    const prompt = buildAiPrompt({ task, currentUser: ALI, allTasks: [task, dep] });
    expect(prompt).not.toMatch(/\bundefined\b/);
    expect(prompt).not.toMatch(/(^|\n)\s*[-*]\s*[^:\n]*:\s*null\s*$/m);
    expect(prompt).not.toContain('username');
    expect(prompt).not.toContain('ali-id');
    expect(prompt).not.toContain('sajjad-id');
    expect(prompt).not.toContain('SUPABASE');
    expect(prompt).not.toContain('t.me/secret-group-link');
  });

  it('falls back to generic wording when no current user is known (never the Suggested Assignee)', () => {
    const prompt = buildAiPrompt({ task: makeTask(), currentUser: null, allTasks: [makeTask()] });
    expect(prompt).toContain('Team member asking for help: a Copper Project team member');
    expect(prompt).not.toContain('Sajjad');
  });

  it('includes static context: no-access caveat and behaviour instructions', () => {
    const prompt = buildAiPrompt({ task: makeTask(), currentUser: ALI, allTasks: [makeTask()] });
    expect(prompt).toContain('collaborative chemical-engineering project');
    expect(prompt).toContain('no access to the project website, database, Telegram conversations');
    expect(prompt).toContain('Never fabricate project data');
    expect(prompt).toContain('check every deliverable against the Definition of Done');
    expect(prompt).toContain('submission-ready summary');
    expect(prompt).toContain('Do not claim that you have submitted anything to Telegram');
  });
});
