import { describe, expect, it } from 'vitest';
import { LocalDecisionRepository, SupabaseDecisionRepository } from './decisionRepository';
import { makeFakeSupabase } from '../test/fakeSupabase';
import type { DecisionRow } from '../lib/decisions';

const ALI = '11111111-1111-1111-1111-111111111111';
const HELIA = '22222222-2222-2222-2222-222222222222';
const SAJJAD = '33333333-3333-3333-3333-333333333333';
const TAHURA = '44444444-4444-4444-4444-444444444444';

const dbRow = (overrides: Partial<DecisionRow> = {}): DecisionRow => ({
  decision_id: 'DEC-001',
  title: 'Telegram is the decision forum',
  description: 'All decisions are agreed unanimously in Telegram.',
  decision_date: '2026-12-01',
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
  created_by: SAJJAD,
  ...overrides,
});

const validInput = {
  decisionId: 'DEC-002',
  title: 'Use DEC IDs',
  description: 'Every decision gets a unique DEC ID.',
  decisionDate: '2026-12-05',
};

/**
 * In-memory simulation of the migration 0006 RPC guards (auth.uid() actor +
 * profiles.is_coordinator). The real enforcement lives in Postgres SQL and is
 * covered by supabase/tests/project_decisions_tests.sql; this suite verifies
 * that the repository sends the right RPC arguments and surfaces backend
 * rejections when the UI is bypassed.
 */
function makeDecisionBackend(options: { coordinatorId?: string | null; rows?: DecisionRow[] } = {}) {
  const coordinatorId = options.coordinatorId ?? null;
  const { client, calls, tables } = makeFakeSupabase({
    tables: {
      profiles: [
        { id: ALI, is_owner: true, is_coordinator: false },
        { id: HELIA, is_owner: false, is_coordinator: coordinatorId === HELIA },
        { id: SAJJAD, is_owner: true, is_coordinator: coordinatorId === SAJJAD },
        { id: TAHURA, is_owner: false, is_coordinator: coordinatorId === TAHURA },
      ],
      project_decisions: options.rows ?? [],
    },
    rpcHandlers: {},
  });
  let actor: string | null = null;
  const rows = tables.project_decisions as DecisionRow[];

  // Replace rpcHandlers after construction so they capture `rows` and `actor`.
  (client.rpc as any) = async (name: string, args: any) => {
    calls.push({ rpc: name, args });
    const deny = () => ({ data: null, error: { message: 'only the Coordinator / Timekeeper may record project decisions' } });
    if (name === 'create_project_decision' || name === 'update_project_decision') {
      if (!actor) return { data: null, error: { message: 'not authenticated' } };
      const isCoordinator = coordinatorId === actor;
      if (!isCoordinator) return deny();
      const id = name === 'create_project_decision' ? args.p_decision_id : args.p_new_decision_id;
      const currentId = name === 'update_project_decision' ? args.p_decision_id : null;
      if (rows.some((r) => r.decision_id === id && r.decision_id !== currentId)) {
        return { data: null, error: { message: `decision ID ${id} already exists` } };
      }
      const title = args.p_title.trim();
      const description = args.p_description.trim();
      const decisionDate = args.p_decision_date;
      if (!id.trim() || !title || !description || !decisionDate) {
        return { data: null, error: { message: 'required decision fields cannot be blank' } };
      }
      const now = new Date().toISOString();
      if (name === 'create_project_decision') {
        const created = dbRow({
          decision_id: id.trim(), title, description, decision_date: decisionDate,
          created_at: now, updated_at: now, created_by: actor,
        });
        rows.push(created);
        return { data: created, error: null };
      }
      const existing = rows.find((r) => r.decision_id === currentId);
      if (!existing) return { data: null, error: { message: 'decision not found' } };
      const createdAt = existing.created_at;
      const createdBy = existing.created_by;
      existing.decision_id = id.trim();
      existing.title = title;
      existing.description = description;
      existing.decision_date = decisionDate;
      existing.updated_at = now;
      return { data: { ...existing, created_at: createdAt, created_by: createdBy }, error: null };
    }
    return { data: null, error: null };
  };

  return {
    client,
    calls,
    rows,
    setActor: (id: string | null) => { actor = id; },
  };
}

describe('LocalDecisionRepository (preview)', () => {
  it('returns an honest empty list and disables writes', async () => {
    const repo = new LocalDecisionRepository();
    expect(await repo.listDecisions()).toEqual([]);
    await expect(repo.createDecision(validInput)).rejects.toThrow(/local preview/);
    await expect(repo.updateDecision('DEC-001', validInput)).rejects.toThrow(/local preview/);
  });
});

describe('SupabaseDecisionRepository', () => {
  it('reads ordered decisions for all four authenticated members', async () => {
    const backend = makeDecisionBackend({
      rows: [
        dbRow({ decision_id: 'DEC-001', decision_date: '2026-12-01' }),
        dbRow({ decision_id: 'DEC-010', decision_date: '2026-12-10' }),
        dbRow({ decision_id: 'DEC-003', decision_date: '2026-12-10' }),
      ],
    });
    const repo = new SupabaseDecisionRepository(backend.client);
    for (const member of [ALI, HELIA, SAJJAD, TAHURA]) {
      backend.setActor(member);
      const list = await repo.listDecisions();
      expect(list.map((d) => d.decisionId)).toEqual(['DEC-003', 'DEC-010', 'DEC-001']);
    }
    expect(backend.calls.filter((c) => c.rpc)).toEqual([]);
  });

  it('propagates a read failure', async () => {
    const fake = makeFakeSupabase({
      tables: { project_decisions: [] },
      tableErrors: { project_decisions: 'permission denied for table project_decisions' },
    });
    await expect(new SupabaseDecisionRepository(fake.client).listDecisions())
      .rejects.toThrow('permission denied for table project_decisions');
  });

  it('creates via the hardened RPC and maps the returned row', async () => {
    const backend = makeDecisionBackend({ coordinatorId: SAJJAD });
    backend.setActor(SAJJAD);
    const repo = new SupabaseDecisionRepository(backend.client);
    const created = await repo.createDecision(validInput);
    expect(created).toMatchObject({
      decisionId: 'DEC-002',
      title: 'Use DEC IDs',
      description: 'Every decision gets a unique DEC ID.',
      decisionDate: '2026-12-05',
      createdBy: SAJJAD,
    });
    expect(backend.calls.filter((c) => c.rpc)).toEqual([
      {
        rpc: 'create_project_decision',
        args: {
          p_decision_id: 'DEC-002',
          p_title: 'Use DEC IDs',
          p_description: 'Every decision gets a unique DEC ID.',
          p_decision_date: '2026-12-05',
        },
      },
    ]);
  });

  it('updates via RPC with both current and new ID and returns refreshed timestamp', async () => {
    const backend = makeDecisionBackend({
      coordinatorId: SAJJAD,
      rows: [dbRow({ decision_id: 'DEC-001', created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z' })],
    });
    backend.setActor(SAJJAD);
    const repo = new SupabaseDecisionRepository(backend.client);
    const updated = await repo.updateDecision('DEC-001', validInput);
    expect(updated.decisionId).toBe('DEC-002');
    expect(updated.createdAt).toBe('2026-12-01T10:00:00Z');
    expect(updated.updatedAt).not.toBe('2026-12-01T10:00:00Z');
    expect(backend.calls.filter((c) => c.rpc)[0]).toEqual({
      rpc: 'update_project_decision',
      args: {
        p_decision_id: 'DEC-001',
        p_new_decision_id: 'DEC-002',
        p_title: 'Use DEC IDs',
        p_description: 'Every decision gets a unique DEC ID.',
        p_decision_date: '2026-12-05',
      },
    });
  });

  it('rejects duplicate decision IDs surfaced by the backend', async () => {
    const backend = makeDecisionBackend({ coordinatorId: SAJJAD, rows: [dbRow()] });
    backend.setActor(SAJJAD);
    const repo = new SupabaseDecisionRepository(backend.client);
    await expect(repo.createDecision({ ...validInput, decisionId: 'DEC-001' }))
      .rejects.toThrow('decision ID DEC-001 already exists');
    await expect(repo.updateDecision('DEC-001', validInput))
      .resolves.toMatchObject({ decisionId: 'DEC-002' }); // changing to a free ID works
    const other = makeDecisionBackend({ coordinatorId: SAJJAD, rows: [dbRow(), dbRow({ decision_id: 'DEC-002' })] });
    other.setActor(SAJJAD);
    await expect(new SupabaseDecisionRepository(other.client).updateDecision('DEC-001', validInput))
      .rejects.toThrow('decision ID DEC-002 already exists');
  });

  it('rejects direct create/edit attempts from non-coordinators, including an owner without the flag', async () => {
    const backend = makeDecisionBackend({ coordinatorId: SAJJAD, rows: [dbRow()] });
    const repo = new SupabaseDecisionRepository(backend.client);
    for (const member of [ALI, HELIA, TAHURA, null]) {
      backend.setActor(member);
      await expect(repo.createDecision(validInput)).rejects.toThrow(
        member ? /only the Coordinator \/ Timekeeper/ : /not authenticated/,
      );
      await expect(repo.updateDecision('DEC-001', validInput)).rejects.toThrow(
        member ? /only the Coordinator \/ Timekeeper/ : /not authenticated/,
      );
    }
    // Coordinator still can read the same list; permissions are unchanged.
    backend.setActor(ALI);
    expect((await repo.listDecisions()).map((d) => d.decisionId)).toEqual(['DEC-001']);
  });
});
