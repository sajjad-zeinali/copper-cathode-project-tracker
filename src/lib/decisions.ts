/**
 * Pure helpers for the Project Decisions Register: validation, deterministic
 * ordering, date display, and database row mapping.
 *
 * Decision dates are `date` values (YYYY-MM-DD). They are parsed and formatted
 * directly from their calendar components so they never shift by a day across
 * browser timezones.
 */
import type { DecisionFieldErrors, DecisionInput, ProjectDecision } from '../types/decision';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DECISION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidIsoDate(value: string): boolean {
  if (typeof value !== 'string') return false;
  const m = ISO_DATE_RE.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
}

/** Formats a YYYY-MM-DD calendar date as e.g. "26 Dec 2026" (timezone-safe). */
export function formatDecisionDate(isoDate: string): string {
  if (typeof isoDate !== 'string') return '';
  const m = ISO_DATE_RE.exec(isoDate);
  if (!m || !isValidIsoDate(isoDate)) return isoDate;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/** Extracts the calendar date from an ISO timestamptz for display. */
export function formatTimestampDate(iso: string): string {
  if (typeof iso !== 'string') return '';
  const prefix = iso.slice(0, 10);
  return isValidIsoDate(prefix) ? formatDecisionDate(prefix) : iso;
}

/** Required input fields trimmed and checked; mirrors the database RPC guards. */
export function validateDecisionInput(raw: DecisionInput): {
  values: DecisionInput | null;
  errors: DecisionFieldErrors;
} {
  const values: DecisionInput = {
    decisionId: raw.decisionId.trim(),
    title: raw.title.trim(),
    description: raw.description.trim(),
    decisionDate: raw.decisionDate.trim(),
  };
  const errors: DecisionFieldErrors = {};

  if (!values.decisionId) {
    errors.decisionId = 'Decision ID is required.';
  } else if (!DECISION_ID_RE.test(values.decisionId)) {
    errors.decisionId = 'Use letters, numbers, dots, hyphens or underscores (max 64 characters, no spaces).';
  }

  if (!values.title) {
    errors.title = 'Title is required.';
  } else if (values.title.length > 200) {
    errors.title = 'Title must be 200 characters or fewer.';
  }

  if (!values.description) {
    errors.description = 'Description is required.';
  }

  if (!values.decisionDate) {
    errors.decisionDate = 'Decision date is required.';
  } else if (!isValidIsoDate(values.decisionDate)) {
    errors.decisionDate = 'Enter a valid decision date (YYYY-MM-DD).';
  }

  return Object.keys(errors).length === 0 ? { values, errors } : { values: null, errors };
}

/** Decision date descending, then Decision ID ascending (locale-independent). */
export function sortDecisions(decisions: ProjectDecision[]): ProjectDecision[] {
  return [...decisions].sort((a, b) => {
    if (a.decisionDate !== b.decisionDate) return a.decisionDate < b.decisionDate ? 1 : -1;
    if (a.decisionId !== b.decisionId) return a.decisionId < b.decisionId ? -1 : 1;
    return 0;
  });
}

export interface DecisionRow {
  decision_id: string;
  title: string;
  description: string;
  decision_date: string;
  created_at: string;
  updated_at: string;
  created_by: string | null;
}

export function mapDecisionRow(row: DecisionRow): ProjectDecision {
  return {
    decisionId: row.decision_id,
    title: row.title,
    description: row.description,
    decisionDate: row.decision_date.slice(0, 10),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdBy: row.created_by ?? null,
  };
}
