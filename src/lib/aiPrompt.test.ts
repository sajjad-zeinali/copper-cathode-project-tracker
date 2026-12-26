import { describe, expect, it } from 'vitest';
import fixtureMembers from '../data/fixture-members.json';
import fixtureNodes from '../data/fixture-nodes.json';
import fixtureTasks from '../data/fixture-tasks.json';
import type { Member, Task, WbsNode } from '../types/task';
import { buildAiPrompt } from './aiPrompt';

const ALL_TASKS = fixtureTasks as Task[];
const ALL_NODES = fixtureNodes as WbsNode[];
const ALL_MEMBERS = fixtureMembers as Member[];
const ALI = ALL_MEMBERS.find((m) => m.id === 'ali')!;
const SAJJAD = ALL_MEMBERS.find((m) => m.id === 'sajjad')!;

function realTask(id: string): Task {
  const task = ALL_TASKS.find((t) => t.id === id);
  if (!task) throw new Error(`Fixture task ${id} not found`);
  return task;
}

function build(id: string, overrides: Partial<Task> = {}, currentUser: Member | null = ALI) {
  const task = { ...realTask(id), ...overrides };
  return buildAiPrompt({ task, currentUser, allTasks: ALL_TASKS, members: ALL_MEMBERS, nodes: ALL_NODES });
}

describe('buildAiPrompt — project context and standards', () => {
  it('includes accurate project brief, analytical chain and report structure', () => {
    const prompt = build('1.3.1.1');
    expect(prompt).toContain('Pre-feasibility study (PFS) of cathode-grade copper from oxidized copper ore in Iran');
    expect(prompt).toContain('Principles of Economics and Process Design');
    expect(prompt).toContain('Judge production viability through market, technical and economic analysis');
    expect(prompt).toContain('Market/capacity → process, equipment and location → investment, production cost and revenue');
    expect(prompt).toContain('cash flow, NPV, IRR, payback → viability conclusion');
    expect(prompt).toContain('Ch. 1 Market, Ch. 2 Technical, Ch. 3 Investment, Ch. 4 Financial, References');
  });

  it('includes evidence quality and AI-use rules once, without repetition', () => {
    const prompt = build('1.3.1.1');
    expect(prompt).toContain('≥2 independent sources where feasible');
    expect(prompt).toContain('source, date, unit and link under every table');
    expect(prompt).toContain('AI-generated information is not an acceptable source of project statistics, prices or facts');
    expect(prompt).toContain('I verify every figure and source');
    const projectContext = prompt.slice(0, prompt.indexOf('## Current task'));
    expect(projectContext.match(/≥2 independent sources/g)).toHaveLength(1);
  });

  it('encodes approved workflow rules accurately', () => {
    const prompt = build('1.3.1.1');
    expect(prompt).toContain('Suggested Assignee is advisory, not task ownership');
    expect(prompt).toContain('starting a task records the Actual Executor');
    expect(prompt).toContain('Contributors may join during execution');
    expect(prompt).toContain("Deliverables go to the team's Telegram group, not the website");
    expect(prompt).toContain('website tracks status, activity and Telegram references');
    expect(prompt).toContain('Reviewer is never the Actual Executor or a Contributor');
    expect(prompt).toContain('Direct hard dependencies must be Completed before approval');
    expect(prompt).toContain('Conditional dependencies never block execution or approval');
    expect(prompt).toContain('No access to the website, database, Telegram group');
  });

  it('includes phase context and official template conventions only for report/QA tasks', () => {
    const report = build('6.2.2.2');
    expect(report).toContain('Report Preparation and QA');
    expect(report).toContain('References → Insert Caption');
    expect(report).toContain('Nazanin 14 pt Persian / Times New Roman 12 pt English');
    expect(report).toContain('Abstract/keywords are written last');

    const market = build('1.3.1.1');
    expect(market).toContain('Setup and Coordination');
    expect(market).not.toContain('References → Insert Caption');
    expect(market).not.toContain('Nazanin');
  });

  it('does not include mutable global statistics such as task counts or total hours', () => {
    const prompt = build('6.2.2.2');
    expect(prompt).not.toContain('233 tasks');
    expect(prompt).not.toContain('735.5');
  });
});

describe('buildAiPrompt — dynamic task context', () => {
  it('distinguishes requester from Actual Executor and Suggested Assignee', () => {
    const notStarted = build('6.2.2.2', {}, ALI);
    expect(notStarted).toContain('Requester:** Ali');
    expect(notStarted).toContain('Actual Executor:** none recorded');
    expect(notStarted).not.toContain('Suggested Assignee:**');

    const inProgress = build(
      '6.2.2.2',
      { status: 'in_progress', actualExecutorId: SAJJAD.id, contributors: [ALI.id], reviewerId: ALL_MEMBERS.find((m) => m.id === 'helia')!.id },
      ALI,
    );
    expect(inProgress).toContain('Requester:** Ali');
    expect(inProgress).toContain('Actual Executor:** Sajjad');
    expect(inProgress).toContain('Contributors:** Ali');
    expect(inProgress).toContain('Reviewer:** Helia');

    const selfExecuting = build('6.2.2.2', { status: 'in_progress', actualExecutorId: ALI.id }, ALI);
    expect(selfExecuting).toContain('Actual Executor:** Ali');
  });

  it('uses generic requester wording when no current user is known, never Suggested Assignee', () => {
    const prompt = build('6.2.2.2', {}, null);
    expect(prompt).toContain('Requester:** a Copper Project team member');
    expect(prompt).not.toContain('Suggested Assignee:**');
  });

  it('derives the WBS path dynamically from WbsNode parent relationships', () => {
    const prompt = build('6.2.2.2');
    expect(prompt).toContain(
      '6.0 Final Report Preparation and Quality Assurance → 6.2 Chapter integration → 6.2.2 Investment and financial integration → 6.2.2.2 Integrate Chapter 4',
    );
    const npv = build('5.3.1.1');
    expect(npv).toContain('5.0 Financial Studies (Report Chapter 4) → 5.3 Net present value → 5.3.1 NPV calculation and verification → 5.3.1.1 Calculate NPV');
  });

  it('falls back to phase/category when no nodes are supplied', () => {
    const prompt = buildAiPrompt({ task: realTask('6.2.2.2'), currentUser: ALI, allTasks: ALL_TASKS, members: ALL_MEMBERS });
    expect(prompt).not.toContain('**WBS path:**');
    expect(prompt).toContain('**Phase / category:** Final Report Preparation and Quality Assurance');
  });

  it('includes effort, range, complexity, skills, mapRef and provisional status where applicable', () => {
    const prompt = build('6.2.2.2');
    expect(prompt).toContain('4 h expected (low 3 h · most likely 4 h · high 5 h)');
    expect(prompt).toContain('Medium · report integration');
    expect(prompt).toContain('FIN-01…05, INTRO-04');

    const provisional = build('1.3.2.1');
    expect(provisional).toContain('provisional estimate');
    expect(build('6.2.2.2')).not.toContain('provisional estimate');
  });

  it('translates execution tags into understandable language', () => {
    const col = build('4.3.2.2');
    expect(col).toContain('collaboration required');
    expect(col).not.toContain('[COL]:');

    const grp = build('1.1.1.1');
    expect(grp).toContain('group decision / coordination');
  });

  it('includes blockedReason for blocked tasks and omits it otherwise', () => {
    const blocked = build('6.2.2.2', { status: 'blocked', blockedReason: 'Waiting on upstream cash-flow values' });
    expect(blocked).toContain('**Blocked reason:** Waiting on upstream cash-flow values');
    expect(build('6.2.2.2')).not.toContain('**Blocked reason:**');
  });

  it('includes collaboration requirements and all core task fields', () => {
    const prompt = build('4.3.2.2');
    expect(prompt).toContain('4.3.2.2 — Calculate and independently verify total capital (TCI)');
    expect(prompt).toContain('TCI = FCI + pre-production + IDC + WC');
    expect(prompt).toContain('TCI summary + verifier sign-off');
    expect(prompt).toContain('two independent computations agree to rounding');
    expect(prompt).toContain('4.2.3.1, 4.3.1.2.');
    expect(prompt).toContain('Joint task — independent verification required');
  });
});

describe('buildAiPrompt — decision gates', () => {
  it('renders DEC references and gate text without implying approval', () => {
    const prompt = build('6.2.2.2');
    expect(prompt).toContain('### Decision gates');
    expect(prompt).toContain('DEC references: DEC-08');
    expect(prompt).toContain('Recorded decision outcomes are not available here');
    expect(prompt).toContain('ask me for the group-recorded decision before treating gated content as approved');
    expect(prompt).toContain('do not infer an outcome from a DEC ID or its topic');
    expect(prompt).not.toMatch(/DEC-08\s+(approved|resolved|decided)/i);
  });

  it('renders decision gates when only decRefs exist', () => {
    const prompt = build('1.1.1.1', { gateText: '—' });
    expect(prompt).toContain('DEC references: DEC-01');
    expect(prompt).toContain('Recorded decision outcomes are not available here');
  });
});

describe('buildAiPrompt — dependencies and length', () => {
  it('renders hard and conditional direct dependencies with compact entries for 6.2.2.2', () => {
    const prompt = build('6.2.2.2');
    expect(prompt).toContain('## Direct dependencies');
    expect(prompt).toContain('"Completed" means approval, not that the output is attached');
    expect(prompt).toContain('**Hard dependencies (must be Completed before approval):**');
    expect(prompt).toContain('5.2.2.1 — Assemble the after-tax cash-flow table · Not Started (incomplete) · Expected: cash-flow table (documented equations/units).');
    expect(prompt).toContain('5.6.1.1 — Draft the financial-methods statement and viability conclusion · Not Started (incomplete) · Expected: draft texts.');
    expect(prompt).toContain('**Conditional dependencies (not blocking):**');
    expect(prompt).toContain('5.7.2.1 — Present sensitivity findings · Not Started · Expected: sensitivity subsection draft.');
    expect(prompt).toContain('5.8.1.2 — Calculate indicative debt-service indicators · Not Started · Expected: financing-indicator table.');
    // 6 hard deps → compact lines, no full dependency descriptions
    expect(prompt).not.toContain('  - Description: revenue − cash opex');
    expect(prompt).not.toContain('### Dependencies');
  });

  it('includes descriptions for few hard dependencies (5.3.1.1)', () => {
    const prompt = build('5.3.1.1');
    expect(prompt).toContain('5.1.1.1 — Record the financial assumption set · Not Started (incomplete)');
    expect(prompt).toContain('  - Description: project life, construction period, tax rate/incentives');
    expect(prompt).toContain('5.2.2.1 — Assemble the after-tax cash-flow table · Not Started (incomplete)');
  });

  it('preserves all 13 direct dependency IDs on high-dependency tasks without description bloat', () => {
    const task = realTask('6.2.1.1');
    const prompt = build('6.2.1.1');
    const depBlock = prompt.slice(
      prompt.indexOf('## Direct dependencies'),
      prompt.indexOf('## Expected deliverables'),
    );
    for (const id of task.hardDependencyIds) {
      expect(prompt).toContain(`- ${id} — `);
      expect(prompt).toContain('· Expected:');
    }
    expect(prompt).not.toContain('  - Description:');
    const depLines = depBlock.split('\n').filter((line) => /^- \d+\.\d+/.test(line));
    expect(depLines).toHaveLength(13);
    expect(depLines.every((line) => line.length < 220)).toBe(true);
    expect(depBlock.length).toBeLessThan(2200);
    expect(prompt.length).toBeLessThan(7000);
  });

  it('renders no dependency section for tasks without dependencies', () => {
    const prompt = build('1.3.1.1');
    expect(prompt).not.toContain('## Direct dependencies');
    expect(prompt).not.toContain('**Hard dependencies');
    expect(prompt).not.toContain('**Conditional dependencies');
  });

  it('identifies unresolved dependency IDs honestly without inventing details', () => {
    const prompt = build('5.3.1.1', { hardDependencyIds: ['9.9.9.9'] });
    expect(prompt).toContain('- 9.9.9.9 · details unavailable here; ask me for its title, status and expected output');
    expect(prompt).not.toContain('Unknown task');
  });

  it('never includes transitive dependencies, downstream tasks or the full WBS', () => {
    const prompt = build('6.2.2.2');
    // 4.3.2.2 is a transitive upstream of 6.2.2.2 (via 5.2.2.1) but not a direct dep
    expect(prompt).not.toContain('4.3.2.2');
    expect(prompt).not.toContain('## Downstream tasks');
    expect(prompt).not.toContain('410 nodes');
  });
});

describe('buildAiPrompt — missing fields, constraints and privacy', () => {
  it('flags missing description, expected output and Definition of Done honestly', () => {
    const prompt = build('6.2.2.2', {
      description: '  ',
      expectedOutput: '—',
      definitionOfDone: '—',
      gateText: '—',
      decRefs: [],
      collaborationText: '—',
    });
    expect(prompt).toContain('Not recorded. Ask me what this task involves before proceeding.');
    expect(prompt).toContain('Not recorded. Ask me what deliverable is expected instead of assuming one.');
    expect(prompt).toContain('Not recorded in the task system. Do not invent acceptance criteria');
    expect(prompt).not.toContain('### Collaboration requirements');
    expect(prompt).not.toContain('### Decision gates');
  });

  it('instructs the receiving AI on response structure and prohibitions', () => {
    const prompt = build('6.2.2.2');
    expect(prompt).toContain('Separate confirmed facts, assumptions, calculations and recommendations');
    expect(prompt).toContain('never claim to have posted to Telegram, updated the website, changed status or performed a human review');
    expect(prompt).toContain('1. Confirm your understanding of the task and its role in the project.');
    expect(prompt).toContain('7. Prepare a concise completion summary and a Telegram-ready submission summary');
  });

  it('never leaks private identifiers, credentials, Telegram URLs or website implementation details', () => {
    const prompt = build('6.2.2.2', { telegramRef: 'https://t.me/secret-group-link' });
    expect(prompt).not.toMatch(/\bundefined\b/);
    expect(prompt).not.toContain('null');
    expect(prompt).not.toContain('username');
    expect(prompt).not.toContain('ali-id');
    expect(prompt).not.toContain('sajjad-id');
    expect(prompt).not.toContain('t.me/secret-group-link');
    expect(prompt).not.toContain('SUPABASE');
    expect(prompt).not.toContain('RLS');
    expect(prompt).not.toContain('RPC');
    expect(prompt).not.toContain('VITE_');
  });

  it('resolves unknown executor/member IDs without leaking raw IDs', () => {
    const prompt = build('6.2.2.2', {
      status: 'in_progress',
      actualExecutorId: 'raw-uuid-1234',
      contributors: ['another-uuid-5678'],
    });
    expect(prompt).toContain('assigned (name unavailable)');
    expect(prompt).not.toContain('raw-uuid-1234');
    expect(prompt).not.toContain('another-uuid-5678');
  });
});
