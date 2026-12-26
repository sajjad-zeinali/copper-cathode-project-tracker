/**
 * Data-access boundary. Pages read through TaskRepository; lifecycle writes
 * go exclusively through the approved Postgres RPCs (never direct table
 * writes). Two implementations:
 *  - FixtureTaskRepository (Phase 07A local preview; mutations unavailable)
 *  - SupabaseTaskRepository (Phase 07C; RLS-enforced reads + RPC writes)
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '../lib/supabaseClient';
import type { ActivityEntry, Member, ReviewEntry, Task, WbsNode } from '../types/task';

export interface TaskRepository {
  listMembers(): Promise<Member[]>;
  listNodes(): Promise<WbsNode[]>;
  listTasks(): Promise<Task[]>;
  getTask(taskId: string): Promise<Task | undefined>;
  /** Append-only activity timeline for a task (newest last). */
  getTaskActivity(taskId: string): Promise<ActivityEntry[]>;
  /** Immutable review decisions for a task (cycle order). */
  getTaskReviews(taskId: string): Promise<ReviewEntry[]>;
  // --- Lifecycle mutations (RPC-backed; actor is auth.uid() server-side) ---
  startTask(taskId: string): Promise<void>;
  /** Narrow undo of an accidental start (server enforces the strict window). */
  undoStart(taskId: string): Promise<void>;
  addContributor(taskId: string, userId: string): Promise<void>;
  blockTask(taskId: string, reason: string): Promise<void>;
  unblockTask(taskId: string): Promise<void>;
  releaseTask(taskId: string): Promise<void>;
  submitForReview(taskId: string, telegramRef: string | null): Promise<void>;
  reviewTask(taskId: string, decision: 'approved' | 'rejected', notes: string | null): Promise<void>;
  setSuggestedAssignee(taskId: string, userId: string | null): Promise<void>;
}

// ---------------------------------------------------------------------------
// Supabase row mapping (DB snake_case -> frontend camelCase types)
// ---------------------------------------------------------------------------

interface TaskRow {
  task_id: string;
  description: string;
  expected_output: string;
  definition_of_done: string;
  inputs_text: string;
  conditional_inputs_text: string;
  skills: string;
  complexity: string;
  map_ref: string;
  collaboration_text: string;
  gate_text: string;
  tags: string[];
  effort_low: number;
  effort_most_likely: number;
  effort_high: number;
  effort_expected: number;
  effort_provisional: boolean;
  category_l1: string;
  status: Task['status'];
  actual_executor_id: string | null;
  suggested_assignee_id: string | null;
  reviewer_id: string | null;
  blocked_reason: string | null;
  telegram_ref_url: string | null;
}

export function mapTaskRow(
  row: TaskRow,
  contributors: string[],
  meta: { parentId: string; categoryLabel: string; decRefs: string[]; conditionalDependencyIds: string[]; sortOrder: number },
): Task {
  return {
    id: row.task_id,
    title: '', // filled by caller from wbs_nodes where needed
    description: row.description,
    expectedOutput: row.expected_output,
    definitionOfDone: row.definition_of_done,
    inputsText: row.inputs_text,
    hardDependencyIds: [],
    conditionalDependencyIds: meta.conditionalDependencyIds,
    conditionalInputsText: row.conditional_inputs_text,
    decRefs: meta.decRefs,
    gateText: row.gate_text,
    collaborationText: row.collaboration_text,
    skills: row.skills,
    complexity: row.complexity,
    mapRef: row.map_ref,
    tags: row.tags ?? [],
    parentId: meta.parentId,
    categoryL1: row.category_l1,
    categoryLabel: meta.categoryLabel,
    effort: {
      low: Number(row.effort_low),
      mostLikely: Number(row.effort_most_likely),
      high: Number(row.effort_high),
      expected: Number(row.effort_expected),
    },
    effortProvisional: row.effort_provisional,
    sortOrder: meta.sortOrder,
    suggestedAssigneeId: row.suggested_assignee_id,
    status: row.status,
    actualExecutorId: row.actual_executor_id,
    contributors,
    reviewerId: row.reviewer_id,
    blockedReason: row.blocked_reason,
    telegramRef: row.telegram_ref_url,
  };
}

interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  is_owner: boolean;
  is_coordinator?: boolean;
  theme_preference: string;
}

export function mapMemberRow(row: ProfileRow): Member {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    isOwner: row.is_owner,
    isCoordinator: row.is_coordinator === true,
    themePreference: row.theme_preference,
  };
}

export function rpcErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = String((error as { message: unknown }).message).trim();
    if (msg) return msg;
  }
  return 'Request failed. Please try again.';
}

export class SupabaseTaskRepository implements TaskRepository {
  constructor(private readonly client: SupabaseClient) {}

  private async must<T>(query: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
    const { data, error } = await query;
    if (error) throw new Error(rpcErrorMessage(error));
    return data as T;
  }

  async listMembers(): Promise<Member[]> {
    const rows = await this.must<ProfileRow[]>(
      this.client.from('profiles').select('id, username, display_name, is_owner, is_coordinator, theme_preference').order('display_name'),
    );
    return rows.map(mapMemberRow);
  }

  async listNodes(): Promise<WbsNode[]> {
    const rows = await this.must<Array<{
      node_id: string; title: string; level: WbsNode['level']; parent_id: string | null; sort_order: number;
    }>>(
      this.client.from('wbs_nodes').select('node_id, title, level, parent_id, sort_order').order('sort_order'),
    );
    return rows.map((r) => ({
      id: r.node_id,
      title: r.title,
      level: r.level,
      parentId: r.parent_id,
      sortOrder: r.sort_order,
    }));
  }

  async listTasks(): Promise<Task[]> {
    const [taskRows, nodes, contributors, deps] = await Promise.all([
      this.must<TaskRow[]>(this.client.from('tasks').select('*')),
      this.listNodes(),
      this.must<Array<{ task_id: string; user_id: string }>>(
        this.client.from('task_contributors').select('task_id, user_id'),
      ),
      this.must<Array<{ task_id: string; depends_on_task_id: string; is_conditional: boolean }>>(
        this.client.from('task_dependencies').select('task_id, depends_on_task_id, is_conditional'),
      ),
    ]);
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const hardByTask = new Map<string, string[]>();
    const condByTask = new Map<string, string[]>();
    for (const d of deps) {
      const map = d.is_conditional ? condByTask : hardByTask;
      const list = map.get(d.task_id) ?? [];
      list.push(d.depends_on_task_id);
      map.set(d.task_id, list);
    }
    const contribByTask = new Map<string, string[]>();
    for (const c of contributors) {
      const list = contribByTask.get(c.task_id) ?? [];
      list.push(c.user_id);
      contribByTask.set(c.task_id, list);
    }
    const categoryLabel = (taskId: string) => nodeById.get(`${taskId.split('.')[0]}.0`)?.title ?? taskId.split('.')[0];

    return taskRows.map((row) => {
      const node = nodeById.get(row.task_id);
      const task = mapTaskRow(row, contribByTask.get(row.task_id) ?? [], {
        parentId: node?.parentId ?? '',
        categoryLabel: categoryLabel(row.task_id),
        decRefs: extractDecRefs(row.gate_text),
        conditionalDependencyIds: condByTask.get(row.task_id) ?? [],
        sortOrder: node?.sortOrder ?? 0,
      });
      task.title = node?.title ?? row.task_id;
      task.hardDependencyIds = hardByTask.get(row.task_id) ?? [];
      return task;
    }).sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async getTask(taskId: string): Promise<Task | undefined> {
    const tasks = await this.listTasks();
    return tasks.find((t) => t.id === taskId);
  }

  async getTaskActivity(taskId: string): Promise<ActivityEntry[]> {
    const rows = await this.must<Array<{
      id: number; task_id: string; actor_id: string; event_type: string;
      details: string | null; payload: Record<string, unknown>; created_at: string;
    }>>(
      // Identity order matches insertion/append order and the undo_start_task
      // RPC's `a.id > v_started_id` check, even when timestamps tie.
      this.client.from('task_activity').select('*').eq('task_id', taskId).order('id', { ascending: true }),
    );
    return rows.map((r) => ({
      id: r.id,
      taskId: r.task_id,
      actorId: r.actor_id,
      eventType: r.event_type,
      details: r.details,
      payload: r.payload ?? {},
      createdAt: r.created_at,
    }));
  }

  async getTaskReviews(taskId: string): Promise<ReviewEntry[]> {
    const rows = await this.must<Array<{
      id: number; task_id: string; reviewer_id: string; decision: 'approved' | 'rejected';
      notes: string | null; telegram_ref_at_review: string | null; cycle_no: number; created_at: string;
    }>>(
      this.client.from('task_reviews').select('*').eq('task_id', taskId).order('cycle_no', { ascending: true }),
    );
    return rows.map((r) => ({
      id: r.id,
      taskId: r.task_id,
      reviewerId: r.reviewer_id,
      decision: r.decision,
      notes: r.notes,
      telegramRefAtReview: r.telegram_ref_at_review,
      cycleNo: r.cycle_no,
      createdAt: r.created_at,
    }));
  }

  private async callRpc(name: string, args: Record<string, unknown>): Promise<void> {
    const { error } = await this.client.rpc(name, args);
    if (error) throw new Error(rpcErrorMessage(error));
  }

  async startTask(taskId: string): Promise<void> {
    await this.callRpc('start_task', { p_task_id: taskId });
  }

  async undoStart(taskId: string): Promise<void> {
    await this.callRpc('undo_start_task', { p_task_id: taskId });
  }

  async addContributor(taskId: string, userId: string): Promise<void> {
    await this.callRpc('add_contributor', { p_task_id: taskId, p_user_id: userId });
  }

  async blockTask(taskId: string, reason: string): Promise<void> {
    await this.callRpc('block_task', { p_task_id: taskId, p_reason: reason });
  }

  async unblockTask(taskId: string): Promise<void> {
    await this.callRpc('unblock_task', { p_task_id: taskId });
  }

  async releaseTask(taskId: string): Promise<void> {
    await this.callRpc('release_task', { p_task_id: taskId });
  }

  async submitForReview(taskId: string, telegramRef: string | null): Promise<void> {
    await this.callRpc('submit_for_review', { p_task_id: taskId, p_telegram_ref: telegramRef });
  }

  async reviewTask(taskId: string, decision: 'approved' | 'rejected', notes: string | null): Promise<void> {
    await this.callRpc('review_task', { p_task_id: taskId, p_decision: decision, p_notes: notes });
  }

  async setSuggestedAssignee(taskId: string, userId: string | null): Promise<void> {
    await this.callRpc('set_suggested_assignee', { p_task_id: taskId, p_assignee_id: userId });
  }
}

function extractDecRefs(text: string): string[] {
  return [...new Set([...text.matchAll(/\bDEC-\d+\b/g)].map((m) => m[0]))];
}

let cachedSupabaseRepository: { client: SupabaseClient; repo: SupabaseTaskRepository } | null = null;

/** Supabase repository when configured; null means local fixture (load async). */
export function getTaskRepository(): TaskRepository | null {
  const client = getSupabaseClient();
  if (!client) return null;
  if (!cachedSupabaseRepository || cachedSupabaseRepository.client !== client) {
    cachedSupabaseRepository = { client, repo: new SupabaseTaskRepository(client) };
  }
  return cachedSupabaseRepository.repo;
}

/** Fixture repository via dynamic import (preview builds only). */
export async function getFixtureRepository(): Promise<TaskRepository> {
  const mod = await import('./fixtureRepository');
  return mod.fixtureRepository;
}
