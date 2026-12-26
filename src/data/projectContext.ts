/**
 * Central source of truth for project-level context embedded in the
 * "Copy AI Prompt" text. Kept separate from the prompt assembler so project
 * facts, quality rules and workflow rules have one reviewable home.
 *
 * Authoritative sources (verified against current files):
 *  - PHASE-01-PROJECT-DISCOVERY-AND-READING-PLAN.md §1.1, §4
 *  - PHASE-02-COMPREHENSIVE-PROJECT-UNDERSTANDING.md §1–§2, §4.1, §10
 *  - Project_Template_00.docx (official report template)
 *  - PHASE-03-DECISION-REGISTER.md (DEC-01…11; all Open — no outcome encoded here)
 *  - PHASE-03-COMPREHENSIVE-WBS.md §1 (tag key)
 *  - PHASE-04-COLLABORATION-AND-QA-PLAN.md (standing independent-reviewer rule)
 *  - docs/team-guide/Copper-Project-Team-Guide-FA.pdf (approved team workflow)
 *  - Phase-07-Implementation/07D-END-TO-END-ACCEPTANCE-REPORT.md §4 (A3–A6)
 *  - supabase/migrations/0001_init.sql (A3/A4 guards, Telegram references)
 */

/** Confirmed project facts and analytical structure (Phase 01/02, team guide). */
export const PROJECT_BRIEF: readonly string[] = [
  '- **Project:** Pre-feasibility study (PFS) of cathode-grade copper from oxidized copper ore in Iran — final project for *Principles of Economics and Process Design*, School of Chemical Engineering.',
  '- **Objective:** Judge production viability through market, technical and economic analysis.',
  '- **Chain:** Market/capacity → process, equipment and location → investment, production cost and revenue → cash flow, NPV, IRR, payback → viability conclusion. Each chapter feeds the next; early errors propagate.',
  '- **Final report:** Official template — front matter, Ch. 1 Market, Ch. 2 Technical, Ch. 3 Investment, Ch. 4 Financial, References.',
];

/** Course evidence/AI-use discipline (Session 1 pp. 27, 30; task 1.3.1.1; Phase 02 §2/§5). */
export const EVIDENCE_RULE =
  'Support key numbers, prices and FX with ≥2 independent sources where feasible; give source, date, unit and link under every table. AI-generated information is not an acceptable source of project statistics, prices or facts — I verify every figure and source.';

/** Approved team workflow (A3–A6, QA Plan standing rule, team guide pp. 4–5). */
export const WORKFLOW_RULES: readonly string[] = [
  '- **Ownership:** Suggested Assignee is advisory, not task ownership; starting a task records the Actual Executor, and Contributors may join during execution.',
  "- **Submission:** Deliverables go to the team's Telegram group, not the website; the website tracks status, activity and Telegram references.",
  '- **Independent review:** Reviewer is never the Actual Executor or a Contributor; for `[COL]` tasks, also never the Actual Executor or Contributor of a direct hard dependency.',
  '- **Gating:** Direct hard dependencies must be Completed before approval; starting/submitting may occur earlier. Conditional dependencies never block execution or approval.',
];

/** What the receiving AI can and cannot see. */
export const ACCESS_CAVEAT =
  'No access to the website, database, Telegram group, source documents or upstream deliverables unless I supply them here.';

/** Short phase context keyed by L1 category (task.categoryL1). */
export const PHASE_CONTEXT: Readonly<Record<string, string>> = {
  '1': 'Setup and Coordination: roles, source access, evidence/citation standards, units and file/workbook conventions.',
  '2': 'Market Studies (Ch. 1): product/codes, Iranian supply/demand, exports, price and capacity basis.',
  '3': 'Technical Studies (Ch. 2): feed/design bases, process selection, balance, equipment, utilities, layout and location.',
  '4': 'Investment Studies (Ch. 3): capital, production costs, break-even, product cost and revenue.',
  '5': 'Financial Studies (Ch. 4): cash flow, NPV, IRR, payback and viability conclusion.',
  '6': 'Report Preparation and QA: chapter integration and independent verification/review before final inspection.',
};

/**
 * Official template conventions (Project_Template_00.docx; Phase 01 §4.2–§4.3,
 * Phase 02 §1.1–§1.2). Included only for report-writing/QA tasks (L1 6).
 */
export const REPORT_FORMATTING_RULES: readonly string[] = [
  '- Heading 1–3 styles drive the linked TOC and Lists of Tables/Figures; captions via *References → Insert Caption* (tables above, figures below, Nazanin bold); Normal: Nazanin 14 pt Persian / Times New Roman 12 pt English.',
  '- Chapters 1–3 open with a one-paragraph summary (Ch. 3 names bottlenecks); Ch. 4 with a methods statement. Abstract/keywords are written last, with no number absent from the body.',
];

/** Plain-language rendering of approved WBS execution tags (Phase 03 §1 tag key). */
export const TASK_EXECUTION_TAGS: Readonly<Record<string, string>> = {
  '[COL]': 'collaboration required',
  '[GRP]': 'group decision / coordination',
  '[COND]': 'conditional on a decision or resource gate',
  '[PAR]': 'parallelisable',
  '[SEQ]': 'sequential',
  '[EXP]': 'specialist expertise helpful',
};
