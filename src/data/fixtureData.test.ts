import { describe, expect, it } from 'vitest';
import fixtureMembers from './fixture-members.json';
import fixtureMeta from './fixture-meta.json';
import fixtureNodes from './fixture-nodes.json';
import fixtureTasks from './fixture-tasks.json';
import { buildWbsTree } from '../lib/wbsTree';
import type { Member, Task, WbsNode } from '../types/task';

const tasks = fixtureTasks as Task[];
const nodes = fixtureNodes as WbsNode[];
const members = fixtureMembers as Member[];

/**
 * Fixture integrity: the generated fixture must reconcile exactly with the
 * approved WBS (233 tasks, 410 nodes, 735.5 expected hours) and the corrected
 * assignment map (per-member counts/hours). These tests fail loudly if the
 * sources or the generator change silently.
 */
describe('generated fixture integrity', () => {
  it('has 233 unique executable tasks and 410 nodes in the approved shape', () => {
    expect(tasks).toHaveLength(233);
    expect(new Set(tasks.map((t) => t.id)).size).toBe(233);
    expect(nodes).toHaveLength(410);
    const levels = nodes.reduce<Record<string, number>>((acc, n) => {
      acc[n.level] = (acc[n.level] ?? 0) + 1;
      return acc;
    }, {});
    expect(levels).toEqual({ L1: 6, L2: 53, L3: 108, PARENT: 10, L4: 233 });
  });

  it('reconciles effort totals (Low 514.5 / ML 735 / High 958 / Expected 735.5)', () => {
    const sum = (pick: (t: Task) => number) => tasks.reduce((a, t) => a + pick(t), 0);
    expect(sum((t) => t.effort.low)).toBeCloseTo(514.5, 6);
    expect(sum((t) => t.effort.mostLikely)).toBeCloseTo(735, 6);
    expect(sum((t) => t.effort.high)).toBeCloseTo(958, 6);
    expect(sum((t) => t.effort.expected)).toBeCloseTo(735.5, 6);
  });

  it('carries the approved corrected Suggested Assignee workload exactly', () => {
    expect(members.map((m) => m.displayName).sort()).toEqual(['Ali', 'Helia', 'Sajjad', 'Tahura']);
    expect(members.find((m) => m.displayName === 'Sajjad')?.isOwner).toBe(true);
    expect(members.filter((m) => m.isOwner)).toHaveLength(1);

    const expected: Record<string, { count: number; hours: number }> = {
      ali: { count: 57, hours: 183.2 },
      helia: { count: 59, hours: 182.2 },
      sajjad: { count: 61, hours: 184.9 },
      tahura: { count: 56, hours: 185.2 },
    };
    for (const [memberId, want] of Object.entries(expected)) {
      const mine = tasks.filter((t) => t.suggestedAssigneeId === memberId);
      expect(mine, memberId).toHaveLength(want.count);
      expect(mine.reduce((a, t) => a + t.effort.expected, 0), memberId).toBeCloseTo(want.hours, 6);
    }
  });

  it('is a truthful execution zero-state (no invented completion)', () => {
    for (const t of tasks) {
      expect(t.status).toBe('not_started');
      expect(t.actualExecutorId).toBeNull();
      expect(t.reviewerId).toBeNull();
      expect(t.contributors).toEqual([]);
    }
  });

  it('has 552 hard + 2 conditional dependency pairs, 17 [COL] tasks, 4 provisional estimates', () => {
    const hardPairs = tasks.reduce((a, t) => a + t.hardDependencyIds.length, 0);
    const conditional = tasks.flatMap((t) => t.conditionalDependencyIds.map((d) => `${d}->${t.id}`));
    expect(hardPairs).toBe(552);
    expect(conditional.sort()).toEqual(['5.7.2.1->6.2.2.2', '5.8.1.2->6.2.2.2']);
    expect(tasks.filter((t) => t.tags.includes('[COL]'))).toHaveLength(17);
    expect(tasks.filter((t) => t.effortProvisional).map((t) => t.id).sort()).toEqual([
      '1.3.2.1', '1.6.2.1', '4.3.2.1', '5.4.1.2',
    ]);
    const ids = new Set(tasks.map((t) => t.id));
    for (const t of tasks) {
      for (const dep of [...t.hardDependencyIds, ...t.conditionalDependencyIds]) {
        expect(ids.has(dep), `${t.id} -> ${dep}`).toBe(true);
      }
    }
    expect(fixtureMeta.counts.decDepTaskPairs).toBe(28);
    expect(fixtureMeta.generatedFrom.wbsSha256).toBe(
      'b423a03760bfd9ef69162a6722367399b9d6cfdd730cba35d514278bcbcf6cca',
    );
  });

  it('builds a 6-root WBS tree whose rollups cover all tasks and hours', () => {
    const tree = buildWbsTree(nodes, tasks);
    expect(tree).toHaveLength(6);
    expect(tree.reduce((a, r) => a + r.taskCount, 0)).toBe(233);
    expect(tree.reduce((a, r) => a + r.expectedHours, 0)).toBeCloseTo(735.5, 6);
  });
});
