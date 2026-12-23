-- 0002 corrective migration: COALESCE is syntax, not a pg_catalog function.
-- Re-creates block/unblock/release/submit/review/set_suggested RPCs from
-- corrected 0001_init.sql (identical bodies otherwise). Apply after 0001.
begin;
create or replace function public.block_task(p_task_id text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_task  public.tasks%rowtype;
begin
  if v_actor is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if pg_catalog.btrim(coalesce(p_reason, '')) = '' then
    raise exception 'block reason is required' using errcode = 'P0001';
  end if;
  select * into v_task from public.tasks where task_id = p_task_id for update;
  if not found then
    raise exception 'task not found: %', p_task_id using errcode = 'P0002';
  end if;
  if v_task.actual_executor_id is distinct from v_actor then
    raise exception 'only the actual executor may block this task' using errcode = '42501';
  end if;
  if v_task.status <> 'in_progress' then
    raise exception 'only an In Progress task can be blocked (status %)', v_task.status using errcode = 'P0001';
  end if;
  update public.tasks
     set status = 'blocked', blocked_reason = pg_catalog.btrim(p_reason)
   where task_id = p_task_id;
  insert into public.task_activity (task_id, actor_id, event_type, details, payload)
  values (p_task_id, v_actor, 'blocked', pg_catalog.btrim(p_reason),
          pg_catalog.jsonb_build_object('reason', pg_catalog.btrim(p_reason)));
end;
$$;

create or replace function public.unblock_task(p_task_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_task  public.tasks%rowtype;
begin
  if v_actor is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select * into v_task from public.tasks where task_id = p_task_id for update;
  if not found then
    raise exception 'task not found: %', p_task_id using errcode = 'P0002';
  end if;
  if v_task.actual_executor_id is distinct from v_actor then
    raise exception 'only the actual executor may unblock this task' using errcode = '42501';
  end if;
  if v_task.status <> 'blocked' then
    raise exception 'only a Blocked task can be unblocked (status %)', v_task.status using errcode = 'P0001';
  end if;
  update public.tasks set status = 'in_progress', blocked_reason = null
   where task_id = p_task_id;
  insert into public.task_activity (task_id, actor_id, event_type, details, payload)
  values (p_task_id, v_actor, 'unblocked', null,
          pg_catalog.jsonb_build_object('previous_reason', v_task.blocked_reason));
end;
$$;

create or replace function public.release_task(p_task_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor        uuid := auth.uid();
  v_task         public.tasks%rowtype;
  v_contributors jsonb;
begin
  if v_actor is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select * into v_task from public.tasks where task_id = p_task_id for update;
  if not found then
    raise exception 'task not found: %', p_task_id using errcode = 'P0002';
  end if;
  if v_task.actual_executor_id is distinct from v_actor then
    raise exception 'only the actual executor may release this task' using errcode = '42501';
  end if;
  if v_task.status not in ('in_progress', 'blocked') then
    raise exception 'only an In Progress or Blocked task can be released (status %); release is never allowed while Under Review',
      v_task.status using errcode = 'P0001';
  end if;
  select coalesce(pg_catalog.jsonb_agg(c.user_id), '[]'::jsonb)
    into v_contributors
    from public.task_contributors c
   where c.task_id = p_task_id;

  insert into public.task_activity (task_id, actor_id, event_type, details, payload)
  values (p_task_id, v_actor, 'released', null,
          pg_catalog.jsonb_build_object(
            'previous_executor_id', v_task.actual_executor_id,
            'contributors', v_contributors,
            'telegram_ref_url', v_task.telegram_ref_url,
            'prior_status', v_task.status,
            'blocked_reason', v_task.blocked_reason,
            'started_at', v_task.started_at,
            'submitted_at', v_task.submitted_at));

  delete from public.task_contributors where task_id = p_task_id;

  update public.tasks
     set status = 'not_started',
         actual_executor_id = null,
         telegram_ref_url = null,
         blocked_reason = null,
         started_at = null,
         submitted_at = null
   where task_id = p_task_id;
end;
$$;

create or replace function public.submit_for_review(p_task_id text, p_telegram_ref text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor   uuid := auth.uid();
  v_task    public.tasks%rowtype;
  v_ref     text;
  v_contrib jsonb;
begin
  if v_actor is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_telegram_ref is not null and p_telegram_ref !~ '^https://t\.me/[^\s]{1,500}$' then
    raise exception 'invalid Telegram reference (expected https://t.me/... or null)' using errcode = 'P0001';
  end if;
  select * into v_task from public.tasks where task_id = p_task_id for update;
  if not found then
    raise exception 'task not found: %', p_task_id using errcode = 'P0002';
  end if;
  if v_task.actual_executor_id is distinct from v_actor then
    raise exception 'only the actual executor may submit this task' using errcode = '42501';
  end if;
  if v_task.status <> 'in_progress' then
    raise exception 'only an In Progress task can be submitted (status %)', v_task.status using errcode = 'P0001';
  end if;
  v_ref := coalesce(p_telegram_ref, v_task.telegram_ref_url);
  select coalesce(pg_catalog.jsonb_agg(c.user_id), '[]'::jsonb)
    into v_contrib
    from public.task_contributors c
   where c.task_id = p_task_id;
  update public.tasks
     set status = 'under_review',
         submitted_at = pg_catalog.now(),
         telegram_ref_url = v_ref
   where task_id = p_task_id;
  insert into public.task_activity (task_id, actor_id, event_type, details, payload)
  values (p_task_id, v_actor, 'submitted_for_review', null,
          pg_catalog.jsonb_build_object(
            'executor_id', v_task.actual_executor_id,
            'contributors', v_contrib,
            'telegram_ref_url', v_ref));
end;
$$;

create or replace function public.review_task(p_task_id text, p_decision text, p_notes text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  v_task   public.tasks%rowtype;
  v_cycle  integer;
begin
  if v_actor is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'decision must be approved or rejected' using errcode = 'P0001';
  end if;
  select * into v_task from public.tasks where task_id = p_task_id for update;
  if not found then
    raise exception 'task not found: %', p_task_id using errcode = 'P0002';
  end if;
  if v_task.status <> 'under_review' then
    raise exception 'only an Under Review task can be reviewed (status %); first valid decision wins',
      v_task.status using errcode = 'P0001';
  end if;

  -- A4 (ordinary): reviewer is neither executor nor contributor.
  if v_actor = v_task.actual_executor_id then
    raise exception 'reviewer cannot be the actual executor' using errcode = '42501';
  end if;
  if exists (select 1 from public.task_contributors c
              where c.task_id = p_task_id and c.user_id = v_actor) then
    raise exception 'reviewer cannot be a contributor' using errcode = '42501';
  end if;
  -- A4 ([COL] only): also independent of direct hard-dependency authors.
  if '[COL]' = any (v_task.tags) and exists (
    select 1
      from public.task_dependencies d
      join public.tasks dt on dt.task_id = d.depends_on_task_id
     where d.task_id = p_task_id
       and d.is_conditional = false
       and (dt.actual_executor_id = v_actor
            or exists (select 1 from public.task_contributors c
                        where c.task_id = d.depends_on_task_id and c.user_id = v_actor))) then
    raise exception 'reviewer of a [COL] task cannot be executor/contributor of a direct hard dependency'
      using errcode = '42501';
  end if;

  select coalesce(pg_catalog.max(r.cycle_no), 0) + 1
    into v_cycle
    from public.task_reviews r
   where r.task_id = p_task_id;

  if p_decision = 'approved' then
    if exists (select 1
                 from public.task_dependencies d
                 join public.tasks dt on dt.task_id = d.depends_on_task_id
                where d.task_id = p_task_id
                  and d.is_conditional = false
                  and dt.status <> 'completed') then
      raise exception 'approval blocked: direct hard dependencies are not all Completed'
        using errcode = 'P0001';
    end if;
    update public.tasks
       set status = 'completed', reviewer_id = v_actor, completed_at = pg_catalog.now()
     where task_id = p_task_id;
    insert into public.task_reviews (task_id, reviewer_id, decision, notes, telegram_ref_at_review, cycle_no)
    values (p_task_id, v_actor, 'approved', p_notes, v_task.telegram_ref_url, v_cycle);
    insert into public.task_activity (task_id, actor_id, event_type, details, payload)
    values (p_task_id, v_actor, 'review_approved', p_notes,
            pg_catalog.jsonb_build_object('reviewer_id', v_actor, 'cycle_no', v_cycle,
                                          'telegram_ref_at_review', v_task.telegram_ref_url));
  else
    if pg_catalog.btrim(coalesce(p_notes, '')) = '' then
      raise exception 'rejection requires review notes' using errcode = 'P0001';
    end if;
    update public.tasks set status = 'in_progress' where task_id = p_task_id;
    insert into public.task_reviews (task_id, reviewer_id, decision, notes, telegram_ref_at_review, cycle_no)
    values (p_task_id, v_actor, 'rejected', p_notes, v_task.telegram_ref_url, v_cycle);
    insert into public.task_activity (task_id, actor_id, event_type, details, payload)
    values (p_task_id, v_actor, 'review_rejected', p_notes,
            pg_catalog.jsonb_build_object('reviewer_id', v_actor, 'cycle_no', v_cycle,
                                          'executor_id', v_task.actual_executor_id));
  end if;
end;
$$;

create or replace function public.set_suggested_assignee(p_task_id text, p_assignee_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_task  public.tasks%rowtype;
  v_owner boolean;
begin
  if v_actor is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select coalesce(p.is_owner, false) into v_owner
    from public.profiles p where p.id = v_actor;
  if not coalesce(v_owner, false) then
    raise exception 'only the project owner may change Suggested Assignee' using errcode = '42501';
  end if;
  select * into v_task from public.tasks where task_id = p_task_id for update;
  if not found then
    raise exception 'task not found: %', p_task_id using errcode = 'P0002';
  end if;
  if p_assignee_id is not null
     and not exists (select 1 from public.profiles where id = p_assignee_id) then
    raise exception 'assignee profile not found: %', p_assignee_id using errcode = 'P0002';
  end if;
  update public.tasks set suggested_assignee_id = p_assignee_id where task_id = p_task_id;
  insert into public.task_activity (task_id, actor_id, event_type, details, payload)
  values (p_task_id, v_actor, 'suggested_assignee_changed', null,
          pg_catalog.jsonb_build_object('previous_suggested_assignee_id', v_task.suggested_assignee_id,
                                        'new_suggested_assignee_id', p_assignee_id));
end;
$$;

commit;
