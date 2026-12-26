import { describe, expect, it } from 'vitest';
import {
  formatDecisionDate,
  formatTimestampDate,
  isValidIsoDate,
  mapDecisionRow,
  sortDecisions,
  validateDecisionInput,
  type DecisionRow,
} from './decisions';
import type { ProjectDecision } from '../types/decision';

const row = (overrides: Partial<DecisionRow> = {}): DecisionRow => ({
  decision_id: 'DEC-001',
  title: 'Use Telegram for decisions',
  description: 'Full agreed wording.',
  decision_date: '2026-12-01',
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
  created_by: '22222222-2222-2222-2222-222222222222',
  ...overrides,
});

const decision = (overrides: Partial<ProjectDecision> = {}): ProjectDecision => ({
  decisionId: 'DEC-001',
  title: 'Title',
  description: 'Description',
  decisionDate: '2026-12-01',
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
  createdBy: null,
  ...overrides,
});

describe('decision validation', () => {
  it('trims all required fields and accepts valid IDs and dates', () => {
    const result = validateDecisionInput({
      decisionId: '  DEC-01  ',
      title: '  Agreed scope  ',
      description: '  Agreed in Telegram.  ',
      decisionDate: ' 2024-02-29 ',
    });
    expect(result.errors).toEqual({});
    expect(result.values).toEqual({
      decisionId: 'DEC-01',
      title: 'Agreed scope',
      description: 'Agreed in Telegram.',
      decisionDate: '2024-02-29',
    });
    expect(isValidIsoDate('2024-02-29')).toBe(true);
  });

  it('rejects missing and whitespace-only required fields', () => {
    const result = validateDecisionInput({
      decisionId: '   ',
      title: '   ',
      description: '\n\t  ',
      decisionDate: '   ',
    });
    expect(result.values).toBeNull();
    expect(result.errors).toEqual({
      decisionId: 'Decision ID is required.',
      title: 'Title is required.',
      description: 'Description is required.',
      decisionDate: 'Decision date is required.',
    });
  });

  it('rejects invalid ID characters and overly long titles', () => {
    const result = validateDecisionInput({
      decisionId: 'DEC 001',
      title: 'x'.repeat(201),
      description: 'Desc',
      decisionDate: '2026-12-01',
    });
    expect(result.values).toBeNull();
    expect(result.errors.decisionId).toMatch(/letters, numbers/i);
    expect(result.errors.title).toMatch(/200 characters/);
  });

  it('rejects impossible calendar dates', () => {
    for (const date of ['2026-02-30', '2026-13-01', '2026-00-10', 'not-a-date']) {
      expect(isValidIsoDate(date), date).toBe(false);
      expect(validateDecisionInput({
        decisionId: 'DEC-001', title: 'T', description: 'D', decisionDate: date,
      }).errors.decisionDate).toMatch(/valid decision date/);
    }
  });
});

describe('decision formatting and ordering', () => {
  it('formats decision dates without timezone drift', () => {
    expect(formatDecisionDate('2026-01-01')).toBe('1 Jan 2026');
    expect(formatDecisionDate('2024-02-29')).toBe('29 Feb 2024');
    expect(formatTimestampDate('2026-12-26T23:30:00.000Z')).toBe('26 Dec 2026');
    expect(formatDecisionDate('bad')).toBe('bad');
  });

  it('orders by decision date descending with deterministic ID tie-break', () => {
    const input = [
      decision({ decisionId: 'DEC-004', decisionDate: '2026-12-10' }),
      decision({ decisionId: 'DEC-003', decisionDate: '2026-12-10' }),
      decision({ decisionId: 'DEC-001', decisionDate: '2026-11-01' }),
      decision({ decisionId: 'DEC-010', decisionDate: '2026-12-10' }),
    ];
    expect(sortDecisions(input).map((d) => d.decisionId)).toEqual([
      'DEC-003', 'DEC-004', 'DEC-010', 'DEC-001',
    ]);
    // Input is not mutated.
    expect(input[0].decisionId).toBe('DEC-004');
  });
});

describe('decision row mapping', () => {
  it('maps snake_case row fields and preserves timestamps', () => {
    expect(mapDecisionRow(row())).toEqual({
      decisionId: 'DEC-001',
      title: 'Use Telegram for decisions',
      description: 'Full agreed wording.',
      decisionDate: '2026-12-01',
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-01T10:00:00Z',
      createdBy: '22222222-2222-2222-2222-222222222222',
    });
    expect(mapDecisionRow(row({ created_by: null })).createdBy).toBeNull();
  });
});
