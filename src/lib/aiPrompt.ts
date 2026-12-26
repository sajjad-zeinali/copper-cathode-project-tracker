/**
 * Pure, synchronous generator for the self-contained "Copy AI Prompt" text.
 *
 * Builds a prompt an external AI session can act on without access to this
 * website: centralized project context and approved workflow rules, dynamic
 * task facts from the real records, direct-dependency context, deliverables,
 * acceptance criteria, constraints and an actionable response format.
 * Only whitelisted task/member fields are used — never credentials, env
 * values, usernames, member IDs or Telegram URLs. No I/O; unit-tested directly.
 */
import {
  ACCESS_CAVEAT,
  EVIDENCE_RULE,
  PHASE_CONTEXT,
  PROJECT_BRIEF,
  REPORT_FORMATTING_RULES,
  TASK_EXECUTION_TAGS,
  WORKFLOW_RULES,
} from '../data/projectContext';
import { TASK_STATUS_LABELS, type Member, type Task, type WbsNode } from '../types/task';
import { formatHours } from './taskUtils';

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

function memberName(id: string | null | undefined, byId: Map<string, Member>): string | null {
  if (!id) return null;
  const name = present(byId.get(id)?.displayName);
  return name ?? 'assigned (name unavailable)';
}

/** Derives the WBS path from actual parent relationships; never hardcodes hierarchy. */
function wbsPath(task: Task, nodes: WbsNode[]): string | null {
  if (nodes.length === 0) return null;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const chain: string[] = [];
  const seen = new Set<string>();
  let current: WbsNode | undefined = byId.get(task.id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.unshift(`${current.id} ${current.title}`);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return chain.length > 0 ? chain.join(' → ') : null;
}

function effortText(task: Task): string | null {
  const e = task.effort;
  if (!e || typeof e.expected !== 'number') return null;
  const range =
    typeof e.low === 'number' && typeof e.mostLikely === 'number' && typeof e.high === 'number'
      ? ` (low ${formatHours(e.low)} h · most likely ${formatHours(e.mostLikely)} h · high ${formatHours(e.high)} h)`
      : '';
  return `${formatHours(e.expected)} h expected${range}${task.effortProvisional ? ' · provisional estimate' : ''}`;
}

function tagText(tags: string[] | undefined): string | null {
  if (!Array.isArray(tags)) return null;
  const labels = tags
    .map((tag) => TASK_EXECUTION_TAGS[tag])
    .filter((label): label is string => Boolean(label));
  return labels.length > 0 ? labels.join(' · ') : null;
}

function uniqueIds(ids: string[] | undefined, exclude: Set<string>): string[] {
  if (!Array.isArray(ids)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of ids) {
    if (typeof id !== 'string' || !id || exclude.has(id) || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

export interface AiPromptInput {
  task: Task;
  /** Authenticated user (never the task's Suggested Assignee). Null → generic wording. */
  currentUser?: Member | null;
  allTasks: Task[];
  /** Used to resolve Actual Executor / Contributors / Reviewer display names. */
  members?: Member[];
  /** Used to derive the WBS hierarchy path from parent relationships. */
  nodes?: WbsNode[];
}

export function buildAiPrompt({ task, currentUser, allTasks, members = [], nodes = [] }: AiPromptInput): string {
  const byId = new Map(allTasks.map((t) => [t.id, t]));
  const membersById = new Map(members.map((m) => [m.id, m]));
  const requester = present(currentUser?.displayName) ?? 'a Copper Project team member';
  const phaseContext = present(PHASE_CONTEXT[task.categoryL1]);
  const isReportTask = task.categoryL1 === '6';

  const parts: string[] = [
    `# AI assistant brief — Copper Project task ${task.id}`,
    '',
    'You are helping one team member execute a single task in the Copper Project. Work only on this task.',
    '',
    '## Project context',
    '',
    ...PROJECT_BRIEF,
    '',
    `- **Evidence and data quality:** ${EVIDENCE_RULE}`,
    '',
    '**Approved workflow:**',
    '',
    ...WORKFLOW_RULES,
    '',
    ACCESS_CAVEAT,
  ];

  if (phaseContext) parts.push('', `- **Phase context:** ${phaseContext}`);
  if (isReportTask) {
    parts.push('', '**Official report template conventions (report/QA tasks):**', '', ...REPORT_FORMATTING_RULES);
  }

  // --- Current task -------------------------------------------------------
  parts.push('', '## Current task', '');
  parts.push(
    `- **Requester:** ${requester} (signed-in member; not necessarily the executor).`,
    `- **Task:** ${task.id} — ${present(task.title) ?? 'Title not recorded.'} · ${statusLabel(task.status)}`,
  );

  const executor = memberName(task.actualExecutorId, membersById);
  parts.push(executor ? `- **Actual Executor:** ${executor}` : '- **Actual Executor:** none recorded');
  if (Array.isArray(task.contributors) && task.contributors.length > 0) {
    const names = task.contributors.map((id) => memberName(id, membersById)).join(', ');
    parts.push(`- **Contributors:** ${names}`);
  }
  const reviewer = memberName(task.reviewerId, membersById);
  if (reviewer) parts.push(`- **Reviewer:** ${reviewer}`);
  if (task.status === 'blocked' && present(task.blockedReason)) {
    parts.push(`- **Blocked reason:** ${present(task.blockedReason)}`);
  }

  const path = wbsPath(task, nodes);
  if (path) {
    parts.push(`- **WBS path:** ${path}`);
  } else {
    const category = present(task.categoryLabel);
    if (category) parts.push(`- **Phase / category:** ${category}`);
  }
  const effort = effortText(task);
  if (effort) parts.push(`- **Expected effort:** ${effort}`);
  const complexity = present(task.complexity);
  const skills = present(task.skills);
  if (complexity || skills) {
    parts.push(`- **Complexity / skills:** ${[complexity, skills].filter((v): v is string => Boolean(v)).join(' · ')}`);
  }
  const mapRef = present(task.mapRef);
  if (mapRef) parts.push(`- **Report coverage (mapRef):** ${mapRef}`);
  const tags = tagText(task.tags);
  if (tags) parts.push(`- **Execution characteristics:** ${tags}`);

  parts.push('', '### Description', '', present(task.description) ?? 'Not recorded. Ask me what this task involves before proceeding.');

  const inputs = present(task.inputsText);
  if (inputs) parts.push('', '### Inputs and resources', '', inputs);
  const conditionalInputs = present(task.conditionalInputsText);
  if (conditionalInputs) parts.push('', '### Conditional inputs', '', conditionalInputs);
  const collaboration = present(task.collaborationText);
  if (collaboration) parts.push('', '### Collaboration requirements', '', collaboration);

  const gate = present(task.gateText);
  const decRefs = Array.isArray(task.decRefs)
    ? task.decRefs.filter((id) => typeof id === 'string' && id.trim() !== '')
    : [];
  if (gate || decRefs.length > 0) {
    const lines = [gate, decRefs.length > 0 ? `DEC references: ${decRefs.join(', ')}` : null].filter(
      (line): line is string => Boolean(line),
    );
    parts.push(
      '',
      '### Decision gates',
      '',
      ...lines,
      'Recorded decision outcomes are not available here — ask me for the group-recorded decision before treating gated content as approved; do not infer an outcome from a DEC ID or its topic.',
    );
  }

  // --- Direct dependencies ------------------------------------------------
  const self = new Set([task.id]);
  const hardIds = uniqueIds(task.hardDependencyIds, self);
  const hardSet = new Set(hardIds);
  const conditionalIds = uniqueIds(task.conditionalDependencyIds, new Set([...self, ...hardSet]));

  if (hardIds.length > 0 || conditionalIds.length > 0) {
    // Full dependency descriptions are useful with few dependencies; on
    // integration/verification tasks (up to 13 hard deps) compact lines avoid
    // burying the task in upstream prose.
    const includeHardDescription = hardIds.length <= 3;
    parts.push(
      '',
      '## Direct dependencies',
      '',
      'The website stores status and history, not submitted deliverables. "Completed" means approval, not that the output is attached — ask me for any upstream value or file you need.',
    );

    const render = (id: string, kind: 'hard' | 'conditional', showDescription: boolean): string => {
      const dep = byId.get(id);
      const relation =
        kind === 'hard'
          ? 'hard dependency — must be Completed before approval'
          : 'conditional dependency — does not block execution or approval';
      if (!dep) {
        return `- ${id} · details unavailable here; ask me for its title, status and expected output (${relation}).`;
      }
      const status = statusLabel(dep.status);
      const incomplete = kind === 'hard' && dep.status !== 'completed' ? ' (incomplete)' : '';
      const expected = present(dep.expectedOutput) ?? 'not recorded';
      const line = `- ${id} — ${present(dep.title) ?? 'Title not recorded'} · ${status}${incomplete} · Expected: ${expected}`;
      const description = showDescription ? present(dep.description) : null;
      return description ? `${line}\n  - Description: ${description}` : line;
    };

    if (hardIds.length > 0) {
      parts.push('', '**Hard dependencies (must be Completed before approval):**', '');
      parts.push(...hardIds.map((id) => render(id, 'hard', includeHardDescription)));
    }
    if (conditionalIds.length > 0) {
      parts.push('', '**Conditional dependencies (not blocking):**', '');
      parts.push(...conditionalIds.map((id) => render(id, 'conditional', true)));
    }
  }

  // --- Expected deliverables ---------------------------------------------
  parts.push(
    '',
    '## Expected deliverables',
    '',
    present(task.expectedOutput) ?? 'Not recorded. Ask me what deliverable is expected instead of assuming one.',
    '',
    'The team posts and submits it in Telegram; you do not submit it.',
  );

  // --- Quality and acceptance criteria ------------------------------------
  parts.push(
    '',
    '## Quality and acceptance criteria',
    '',
    '**Definition of Done:**',
    '',
    present(task.definitionOfDone) ??
      'Not recorded in the task system. Do not invent acceptance criteria — ask me what completion criteria apply before finalizing any deliverable.',
    '',
    'Flag gaps rather than filling them with unverified values.',
  );

  // --- Constraints and working rules --------------------------------------
  parts.push(
    '',
    '## Constraints and working rules',
    '',
    'Never fabricate data, results, sources, citations, decisions or completed work; do not assume DEC outcomes or project choices (feed, process, capacity, location, price, calendar, financial assumptions).',
    '',
    'Separate confirmed facts, assumptions, calculations and recommendations; label assumptions and ask focused questions when essentials are missing. Stay within scope; never claim to have posted to Telegram, updated the website, changed status or performed a human review.',
  );

  // --- Expected response --------------------------------------------------
  parts.push(
    '',
    '## Expected response',
    '',
    '1. Confirm your understanding of the task and its role in the project.',
    '2. Identify missing inputs, upstream deliverables and essential clarifications (including gate outcomes).',
    '3. Explain a practical, task-specific execution plan.',
    '4. Help execute step by step as I supply actual outputs and sources.',
    '5. Check outputs against the Definition of Done and evidence standards.',
    '6. Identify unsupported claims, unresolved assumptions and limitations.',
    '7. Prepare a concise completion summary and a Telegram-ready submission summary for me to post myself.',
  );

  return parts.join('\n');
}
