import { describe, expect, it } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { SupabaseTaskRepository } from './repository';

const ALI = '11111111-1111-1111-1111-111111111111';
const SAJJAD = '33333333-3333-3333-3333-333333333333';

function seedTables() {
  return {
    profiles: [
      { id: ALI, username: 'ali', display_name: 'Ali', is_owner: false, theme_preference: 'dark' },
      { id: SAJJAD, username: 'sajjad', display_name: 'Sajjad', is_owner: true, theme_preference: 'system' },
    ],
    wbs_nodes: [
      { node_id: '1.0', title: 'Project Setup', level: 'L1', parent_id: null, sort_order: 0 },
      { node_id: '1.1.1.1', title: 'Confirm identities', level: 'L4', parent_id: '1.1.1', sort_order: 5 },
      { node_id: '1.1.1.2', title: 'Second task', level: 'L4', parent_id: '1.1.1', sort_order: 6 },
    ],
    tasks: [
      {
        task_id: '1.1.1.1', description: 'd1', expected_output: 'o1', definition_of_done: 'done1',
        inputs_text: 'in1', conditional_inputs_text: '—', skills: 'coordination', complexity: 'Low',
        map_ref: 'FRONT-01', collaboration_text: 'single', gate_text: 'decision gate DEC-01',
        tags: ['[GRP]'], effort_low: 0.5, effort_most_likely: 0.75, effort_high: 1, effort_expected: 0.8,
        effort_provisional: false, category_l1: '1', status: 'in_progress',
        actual_executor_id: ALI, suggested_assignee_id: SAJJAD, reviewer_id: null,
        blocked_reason: null, telegram_ref_url: null,
      },
      {
        task_id: '1.1.1.2', description: 'd2', expected_output: 'o2', definition_of_done: 'done2',
        inputs_text: 'in2', conditional_inputs_text: '—', skills: 'coordination', complexity: 'Low',
        map_ref: 'FRONT-01', collaboration_text: 'single', gate_text: '—',
        tags: [], effort_low: 1, effort_most_likely: 1.5, effort_high: 2, effort_expected: 1.5,
        effort_provisional: false, category_l1: '1', status: 'not_started',
        actual_executor_id: null, suggested_assignee_id: ALI, reviewer_id: null,
        blocked_reason: null, telegram_ref_url: null,
      },
    ],
    task_dependencies: [
      { task_id: '1.1.1.2', depends_on_task_id: '1.1.1.1', is_conditional: false },
    ],
    task_contributors: [
      { task_id: '1.1.1.1', user_id: SAJJAD },
    ],
    task_activity: [
      {
        id: 1, task_id: '1.1.1.1', actor_id: ALI, event_type: 'started', details: null,
        payload: { actual_executor_id: ALI }, created_at: '2026-12-23T10:00:00Z',
      },
    ],
    task_reviews: [],
  };
}

describe('SupabaseTaskRepository mapping', () => {
  it('maps members with username/owner/theme', async () => {
    const fake = makeFakeSupabase({ tables: seedTables() });
    const repo = new SupabaseTaskRepository(fake.client);
    const members = await repo.listMembers();
    expect(members).toHaveLength(2);
    expect(members[1]).toMatchObject({ username: 'sajjad', displayName: 'Sajjad', isOwner: true });
  });

  it('maps tasks with node titles, dependencies, contributors and DEC refs', async () => {
    const fake = makeFakeSupabase({ tables: seedTables() });
    const repo = new SupabaseTaskRepository(fake.client);
    const tasks = await repo.listTasks();
    expect(tasks.map((t) => t.id)).toEqual(['1.1.1.1', '1.1.1.2']);
    const first = tasks[0];
    expect(first.title).toBe('Confirm identities');
    expect(first.status).toBe('in_progress');
    expect(first.actualExecutorId).toBe(ALI);
    expect(first.suggestedAssigneeId).toBe(SAJJAD);
    expect(first.contributors).toEqual([SAJJAD]);
    expect(first.decRefs).toEqual(['DEC-01']);
    expect(first.effort.expected).toBe(0.8);
    expect(tasks[1].hardDependencyIds).toEqual(['1.1.1.1']);
  });

  it('maps activity history in append/id order (matching the undo_start RPC)', async () => {
    const fake = makeFakeSupabase({ tables: seedTables() });
    const repo = new SupabaseTaskRepository(fake.client);
    const activity = await repo.getTaskActivity('1.1.1.1');
    expect(activity).toHaveLength(1);
    expect(activity[0]).toMatchObject({ eventType: 'started', actorId: ALI });
    expect(fake.calls).toContainEqual({ table: 'task_activity', orderBy: 'id' });
  });

  it('calls RPCs with the approved argument names and propagates server errors', async () => {
    const fake = makeFakeSupabase({
      tables: seedTables(),
      rpcErrors: { review_task: 'approval blocked: direct hard dependencies are not all Completed' },
    });
    const repo = new SupabaseTaskRepository(fake.client);

    await repo.startTask('1.1.1.2');
    await repo.undoStart('1.1.1.2');
    await repo.addContributor('1.1.1.2', SAJJAD);
    await repo.blockTask('1.1.1.2', 'waiting');
    await repo.unblockTask('1.1.1.2');
    await repo.submitForReview('1.1.1.2', 'https://t.me/copper/1');
    await repo.releaseTask('1.1.1.2');
    await repo.setSuggestedAssignee('1.1.1.2', null);
    await expect(repo.reviewTask('1.1.1.2', 'approved', null)).rejects.toThrow('approval blocked');

    const rpcs = fake.calls.filter((c) => c.rpc);
    expect(rpcs.map((c) => c.rpc)).toEqual([
      'start_task', 'undo_start_task', 'add_contributor', 'block_task', 'unblock_task',
      'submit_for_review', 'release_task', 'set_suggested_assignee', 'review_task',
    ]);
    expect(rpcs[0].args).toEqual({ p_task_id: '1.1.1.2' });
    expect(rpcs[1].args).toEqual({ p_task_id: '1.1.1.2' });
    expect(rpcs[2].args).toEqual({ p_task_id: '1.1.1.2', p_user_id: SAJJAD });
    expect(rpcs[5].args).toEqual({ p_task_id: '1.1.1.2', p_telegram_ref: 'https://t.me/copper/1' });
    expect(rpcs[7].args).toEqual({ p_task_id: '1.1.1.2', p_assignee_id: null });
  });
});
