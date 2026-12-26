/**
 * Data-access boundary for the Project Decisions Register.
 *
 * Reads use an RLS-protected SELECT (all four authenticated members).
 * Writes go exclusively through the hardened SECURITY DEFINER RPCs
 * `create_project_decision` / `update_project_decision`, which enforce the
 * Coordinator / Timekeeper role server-side via auth.uid().
 *
 * In unconfigured local preview builds, reads return an honest empty list and
 * writes stay disabled — no fake decisions are ever shown.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { rpcErrorMessage } from './repository';
import { getSupabaseClient } from '../lib/supabaseClient';
import { mapDecisionRow, sortDecisions, type DecisionRow } from '../lib/decisions';
import type { DecisionInput, ProjectDecision } from '../types/decision';

export interface DecisionRepository {
  listDecisions(): Promise<ProjectDecision[]>;
  createDecision(input: DecisionInput): Promise<ProjectDecision>;
  updateDecision(currentDecisionId: string, input: DecisionInput): Promise<ProjectDecision>;
}

const PREVIEW_MUTATION_UNAVAILABLE =
  'Decisions are read-only in local preview mode. Sign in with the backend connected to make changes.';

export class LocalDecisionRepository implements DecisionRepository {
  async listDecisions(): Promise<ProjectDecision[]> {
    return [];
  }
  async createDecision(_input: DecisionInput): Promise<ProjectDecision> {
    throw new Error(PREVIEW_MUTATION_UNAVAILABLE);
  }
  async updateDecision(_currentDecisionId: string, _input: DecisionInput): Promise<ProjectDecision> {
    throw new Error(PREVIEW_MUTATION_UNAVAILABLE);
  }
}

export class SupabaseDecisionRepository implements DecisionRepository {
  constructor(private readonly client: SupabaseClient) {}

  async listDecisions(): Promise<ProjectDecision[]> {
    const { data, error } = await this.client
      .from('project_decisions')
      .select('decision_id, title, description, decision_date, created_at, updated_at, created_by');
    if (error) throw new Error(rpcErrorMessage(error));
    return sortDecisions(((data ?? []) as DecisionRow[]).map(mapDecisionRow));
  }

  private async callDecisionRpc(name: string, args: Record<string, unknown>): Promise<ProjectDecision> {
    const { data, error } = await this.client.rpc(name, args);
    if (error) throw new Error(rpcErrorMessage(error));
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error('The server did not return the saved decision.');
    return mapDecisionRow(row as DecisionRow);
  }

  async createDecision(input: DecisionInput): Promise<ProjectDecision> {
    return this.callDecisionRpc('create_project_decision', {
      p_decision_id: input.decisionId,
      p_title: input.title,
      p_description: input.description,
      p_decision_date: input.decisionDate,
    });
  }

  async updateDecision(currentDecisionId: string, input: DecisionInput): Promise<ProjectDecision> {
    return this.callDecisionRpc('update_project_decision', {
      p_decision_id: currentDecisionId,
      p_new_decision_id: input.decisionId,
      p_title: input.title,
      p_description: input.description,
      p_decision_date: input.decisionDate,
    });
  }
}

let cached: { client: SupabaseClient; repo: SupabaseDecisionRepository } | null = null;
const localRepo = new LocalDecisionRepository();

/** Supabase repository when configured; local preview repository otherwise. */
export function getDecisionRepository(): DecisionRepository {
  const client = getSupabaseClient();
  if (!client) return localRepo;
  if (!cached || cached.client !== client) {
    cached = { client, repo: new SupabaseDecisionRepository(client) };
  }
  return cached.repo;
}
