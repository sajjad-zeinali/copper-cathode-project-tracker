-- ============================================================================
-- 0005_undo_start.sql — narrow undo for an accidental task start.
--
-- Additive migration: one new SECURITY DEFINER RPC, no table/RLS changes.
-- undo_start_task is deliberately much narrower than release_task:
--   * task must be In Progress,
--   * caller must be the Actual Executor recorded by the latest 'started'
--     activity event (payload actual_executor_id must match the caller),
--   * no lifecycle-progressing activity (contributor/block/unblock/submit/
--     review) may exist after that start, and no contributors may exist.
-- On success the task returns to Not Started with the executor cleared and
-- an audit row appended (event 'released' with payload undo_start=true);
-- the original 'started' event is preserved. Release task remains the
-- broader reset for tasks that have progressed further.
-- ============================================================================

begin;

create or replace function public.undo_start_task(p_task_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor            uuid := auth.uid();
  v_task             public.tasks%rowtype;
  v_started_id       bigint;
  v_started_executor uuid;
  v_rows             integer;
begin
  if v_actor is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select * into v_task from public.tasks where task_id = p_task_id for update;
  if not found then
    raise exception 'task not found: %', p_task_id using errcode = 'P0002';
  end if;
  if v_task.status <> 'in_progress' then
    raise exception 'only an In Progress task can have its start undone (status %)',
      v_task.status using errcode = 'P0001';
  end if;
  if v_task.actual_executor_id is distinct from v_actor then
    raise exception 'only the actual executor may undo a start' using errcode = '42501';
  end if;

  -- The assignment being undone must be the one the latest 'started' event
  -- recorded for this caller (same start action), not a later assignment.
  select a.id, (a.payload ->> 'actual_executor_id')::uuid
    into v_started_id, v_started_executor
    from public.task_activity a
   where a.task_id = p_task_id
     and a.event_type = 'started'
   order by a.id desc
   limit 1;
  if v_started_id is null or v_started_executor is distinct from v_actor then
    raise exception 'no matching start event found for this executor; use Release task to reset this task'
      using errcode = 'P0001';
  end if;

  -- No progression since that start: contributors, block/unblock cycles,
  -- submission, or any review decision make a bare undo unsafe. (An owner
  -- Suggested Assignee change after starting does not progress the task
  -- and does not block undo; it is also never reverted by undo.)
  if exists (select 1 from public.task_activity a
              where a.task_id = p_task_id
                and a.id > v_started_id
                and a.event_type in ('contributor_added', 'blocked', 'unblocked',
                                     'submitted_for_review', 'review_approved', 'review_rejected'))
     or exists (select 1 from public.task_contributors c where c.task_id = p_task_id) then
    raise exception 'undo is only available immediately after starting, before any other task activity; use Release task to reset this task'
      using errcode = 'P0001';
  end if;

  insert into public.task_activity (task_id, actor_id, event_type, details, payload)
  values (p_task_id, v_actor, 'released', null,
          pg_catalog.jsonb_build_object(
            'undo_start', true,
            'previous_executor_id', v_task.actual_executor_id,
            'started_at', v_task.started_at));

  update public.tasks
     set status = 'not_started',
         actual_executor_id = null,
         started_at = null,
         submitted_at = null,
         blocked_reason = null,
         telegram_ref_url = null
   where task_id = p_task_id
     and status = 'in_progress'
     and actual_executor_id = v_actor;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'task % changed concurrently; undo refused', p_task_id using errcode = 'P0001';
  end if;
end;
$$;

revoke execute on function public.undo_start_task(text) from public, anon;
grant execute on function public.undo_start_task(text) to authenticated;

notify pgrst, 'reload schema';

commit;
