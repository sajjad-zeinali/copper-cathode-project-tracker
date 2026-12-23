/**
 * Pure generator for the self-contained "Copy AI Prompt" text.
 *
 * Builds a prompt a completely new external AI session can act on: short
 * static project context, the dynamic task facts from the real task record,
 * direct-dependency context, and concise execution/quality instructions.
 * Only whitelisted task/member fields are used — never credentials, env
 * values, usernames, or unrelated member data. No I/O; unit-tested directly.
 */
import { TASK_STATUS_LABELS, type Member, type Task } from '../types/task';

const MISSING_TOKENS = new Set(['', '—', '-', '–', 'undefined', 'null', 'none recorded.']);

/** Trimmed text, or null when empty / a placeholder dash / literal null-ish token. */
function present(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (MISSING_TOKENS.has(trimmed.toLowerCase())) return null;
  return trimmed;
}

function statusLabel(status: Task['status']): string {
  return TASK_STATUS_LABELS[status] ?? status;
}

interface DependencyLine {
  id: string;
  kind: 'hard' | 'conditional';
}

function dependencyBlock(dep: Task | undefined, id: string, kind: 'hard' | 'conditional'): string {
  const kindLabel =
    kind === 'hard'
      ? 'Hard dependency — must be Completed before this task can be approved'
      : 'Conditional dependency — not blocking; relevant only if available/applicable';
  if (!dep) {
    return `- **${id}**\n  - Relationship: ${kindLabel}\n  - Details unavailable in this prompt — ask me for its title, status, and expected output.`;
  }
  const lines = [
    `- **${dep.id} — ${dep.title}**`,
    `  - Relationship: ${kindLabel}`,
    `  - Status: ${statusLabel(dep.status)}${kind === 'hard' && dep.status !== 'completed' ? ' (incomplete)' : ''}`,
  ];
  const expected = present(dep.expectedOutput);
  if (expected) lines.push(`  - Expected output: ${expected}`);
  const description = present(dep.description);
  if (description) lines.push(`  - Description: ${description}`);
  return lines.join('\n');
}

export interface AiPromptInput {
  task: Task;
  /** Authenticated user (never the task's Suggested Assignee). Null → generic wording. */
  currentUser?: Member | null;
  allTasks: Task[];
}

export function buildAiPrompt({ task, currentUser, allTasks }: AiPromptInput): string {
  const byId = new Map(allTasks.map((t) => [t.id, t]));
  const memberName = present(currentUser?.displayName);
  const who = memberName ?? 'a Copper Project team member';

  const parts: string[] = [
    'You are an AI assistant helping one member of the Copper Project team execute a single, specific task. Act as a practical engineering/project collaborator for this task only.',
    '',
    '## Project context',
    '',
    "- The Copper Project is a collaborative chemical-engineering project organized through a structured work breakdown structure (WBS) and a task-management system. Each task has explicit responsibilities, dependencies, expected outputs, and completion criteria.",
    '- You have no access to the project website, database, Telegram conversations, local files, or earlier project discussions unless I supply that information here. Treat the task information below as the authoritative starting context, and ask me for anything missing rather than guessing.',
    '',
    '## My task',
    '',
    `- Team member asking for help: ${who}`,
    `- Task ID: ${task.id}`,
  ];

  const title = present(task.title);
  if (title) parts.push(`- Task title: ${title}`);
  parts.push(`- Status: ${statusLabel(task.status)}`);
  const category = present(task.categoryLabel);
  if (category) parts.push(`- Category: ${category}`);

  const description = present(task.description);
  parts.push('', '### Description', '', description ?? 'Not recorded. Ask me what this task involves before proceeding.');

  const expectedOutput = present(task.expectedOutput);
  parts.push(
    '',
    '### Expected outputs / deliverables',
    '',
    expectedOutput ?? 'Not recorded. Ask me what deliverable is expected instead of assuming one.',
  );

  const definitionOfDone = present(task.definitionOfDone);
  parts.push(
    '',
    '### Definition of Done',
    '',
    definitionOfDone ??
      'Not recorded in the task system. Do not invent acceptance criteria — ask me what completion criteria apply and confirm them with me before finalizing any deliverable.',
  );

  const inputs = present(task.inputsText);
  if (inputs) parts.push('', '### Inputs and resources', '', inputs);

  const conditionalInputs = present(task.conditionalInputsText);
  if (conditionalInputs) parts.push('', '### Conditional inputs', '', conditionalInputs);

  const gate = present(task.gateText);
  if (gate) parts.push('', '### Decision gates', '', gate);

  const collaboration = present(task.collaborationText);
  if (collaboration) parts.push('', '### Collaboration requirements', '', collaboration);

  const skills = present(task.skills);
  if (skills) parts.push('', `Skills involved: ${skills}`);

  const hardIds = (task.hardDependencyIds ?? []).filter((id) => id !== task.id);
  const conditionalIds = (task.conditionalDependencyIds ?? []).filter(
    (id) => id !== task.id && !hardIds.includes(id),
  );
  const deps: DependencyLine[] = [
    ...hardIds.map((id) => ({ id, kind: 'hard' as const })),
    ...conditionalIds.map((id) => ({ id, kind: 'conditional' as const })),
  ];

  if (deps.length > 0) {
    parts.push(
      '',
      '### Dependencies',
      '',
      'The website does not store submitted deliverables; task outputs are shared through the team\'s Telegram group. A dependency marked Completed only means its task status is Completed — ask me for the actual upstream deliverable if you need it and it is not included here.',
      '',
      ...deps.map((d) => dependencyBlock(byId.get(d.id), d.id, d.kind)),
    );
  }

  parts.push(
    '',
    '## How to work on this task',
    '',
    '- First, briefly confirm your understanding of the intended outcome, then propose a concise, task-specific plan broken into manageable steps.',
    '- Identify the inputs you actually have and what is missing. Distinguish known facts from assumptions, label assumptions clearly, and ask focused questions when essential information is missing.',
    '- Never fabricate project data, technical results, references, or completed work.',
    '- Help me execute step by step using the tools and resources I actually have. Explain techniques only where they help complete this task; avoid unnecessary theory and unrelated scope expansion.',
    '- For any incomplete dependency, say whether it blocks execution or whether safe preparatory work can continue.',
    '- Before calling the work done, check every deliverable against the Definition of Done above, flag anything incomplete, unsupported, or inconsistent, and state remaining blockers clearly.',
    '- When the work is ready, help me prepare: (1) the required deliverables, (2) a concise completion summary with evidence or validation results where applicable, any remaining limitations, and (3) a short submission-ready summary suitable for pasting into the Copper Project Telegram group.',
    '- Do not claim that you have submitted anything to Telegram, updated the website, or changed the task status — you have no access to those systems.',
    '',
    'Begin now: confirm your understanding, list any missing inputs or essential questions, then propose the execution plan.',
  );

  return parts.join('\n');
}
