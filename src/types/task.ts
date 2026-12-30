/**
 * Task domain types (Phase 07A frontend shell).
 *
 * Source fields mirror the approved PHASE-04-UPDATED-WBS.md task records and
 * the Phase-06 Suggested Assignee map. Execution fields mirror the Phase 05C
 * data model; in the local fixture they are a truthful zero-state (all
 * Not Started, no executor/contributors/reviewer) until the real backend
 * exists. Suggested Assignee is advisory only and is never an executor.
 */

export type TaskStatus =
  | 'not_started'
  | 'in_progress'
  | 'blocked'
  | 'under_review'
  | 'completed';

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  not_started: 'Not Started',
  in_progress: 'In Progress',
  blocked: 'Blocked',
  under_review: 'Under Review',
  completed: 'Completed',
};

export const TASK_STATUSES: TaskStatus[] = [
  'not_started',
  'in_progress',
  'blocked',
  'under_review',
  'completed',
];

/** Approved total expected effort (hours) — denominator for weighted progress. */
export const TOTAL_EXPECTED_EFFORT_HOURS = 735.5;

/** Documented provisional-estimate footnote (Phase 05C §7). */
export const PROVISIONAL_EFFORT_NOTE =
  'Effort estimates for 4 tasks (1.3.2.1, 1.6.2.1, 4.3.2.1, 5.4.1.2) are provisional.';

export interface Member {
  /** Fixture: slug id. Supabase: auth user uuid (profile id). */
  id: string;
  /** Supabase profiles only; fixture members have no username. */
  username?: string;
  displayName: string;
  /** Sajjad only (Phase 05C §2/§8). */
  isOwner: boolean;
  /** Coordinator / Timekeeper role (migration 0006; default false until assigned). */
  isCoordinator?: boolean;
  /** Supabase profiles only. */
  themePreference?: string;
}

export interface ActivityEntry {
  id: number;
  taskId: string;
  actorId: string;
  eventType: string;
  details: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface ReviewEntry {
  id: number;
  taskId: string;
  reviewerId: string;
  decision: 'approved' | 'rejected';
  notes: string | null;
  telegramRefAtReview: string | null;
  cycleNo: number;
  createdAt: string;
}

export type WbsNodeLevel = 'L1' | 'L2' | 'L3' | 'PARENT' | 'L4';

export interface WbsNode {
  id: string;
  title: string;
  level: WbsNodeLevel;
  parentId: string | null;
  sortOrder: number;
}

export interface EffortEstimate {
  low: number;
  mostLikely: number;
  high: number;
  expected: number;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  expectedOutput: string;
  definitionOfDone: string;
  inputsText: string;
  /** Direct hard dependency task IDs (never DEC tokens). */
  hardDependencyIds: string[];
  /** Conditional dependency task IDs — never blocking. */
  conditionalDependencyIds: string[];
  /** Verbatim WBS conditional-inputs text (may be an em dash). */
  conditionalInputsText: string;
  /** DEC references appearing in the Dep/Gate text (display-only in v1). */
  decRefs: string[];
  gateText: string;
  collaborationText: string;
  skills: string;
  complexity: string;
  mapRef: string;
  tags: string[];
  parentId: string;
  categoryL1: string;
  categoryLabel: string;
  effort: EffortEstimate;
  effortProvisional: boolean;
  sortOrder: number;
  /** Advisory only. From the Phase-06 map; only Sajjad may change it later. */
  suggestedAssigneeId: string | null;
  // --- Execution state (zero-state in the Phase 07A fixture) ---
  status: TaskStatus;
  /** Set only by starting a task (later backend phase). Null until then. */
  actualExecutorId: string | null;
  contributors: string[];
  reviewerId: string | null;
  blockedReason: string | null;
  telegramRef: string | null;
}

export interface TaskFilter {
  query: string;
  categoryL1: string | null;
  status: TaskStatus | null;
  suggestedAssigneeId: string | null;
  /** '__none__' means "not started / no actual executor". */
  actualExecutorId: string | null;
}

export interface DashboardStats {
  total: number;
  completed: number;
  notStarted: number;
  inProgress: number;
  underReview: number;
  blocked: number;
  completionPercent: number;
  /** Sum(Expected of Completed) / 735.5 * 100 (approved formula). */
  weightedPercent: number;
  completedEffort: number;
}

/** Per-member weighted progress: completed work credited to its Actual Executor. */
export interface MemberProgress {
  memberId: string;
  displayName: string;
  /** Expected hours of Completed tasks whose Actual Executor is this member. */
  completedEffort: number;
  /** Expected hours of uncompleted tasks suggested to this member, Completed
   *  tasks with no executor suggested to this member, and Completed tasks
   *  executed by this member (whoever they were suggested to). */
  eligibleEffort: number;
  /** completedEffort / eligibleEffort * 100, or null when eligibleEffort is 0. */
  percent: number | null;
}
