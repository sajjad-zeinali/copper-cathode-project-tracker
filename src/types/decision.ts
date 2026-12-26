/**
 * Project Decisions Register domain types.
 *
 * A decision is the official record of something already discussed and
 * unanimously agreed in Telegram. This app only records outcomes — it has no
 * voting, proposals, comments, or approval workflow.
 */

export interface ProjectDecision {
  decisionId: string;
  title: string;
  description: string;
  /** Date column (YYYY-MM-DD), displayed without timezone conversion. */
  decisionDate: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
}

export interface DecisionInput {
  decisionId: string;
  title: string;
  description: string;
  decisionDate: string;
}

export type DecisionField = keyof DecisionInput;

export type DecisionFieldErrors = Partial<Record<DecisionField, string>>;
