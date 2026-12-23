-- 0003 corrective migration: Postgres ARE regex repetition counts are
-- capped at 255, so the literal {1,500} will not compile. Equivalent:
-- [^\s]+ plus char_length <= 513 (13-char https://t.me/ prefix + 500).
begin;
alter table public.tasks drop constraint tasks_telegram_ref_url_check;
alter table public.tasks add constraint tasks_telegram_ref_url_check check (
  telegram_ref_url is null
  or (telegram_ref_url ~ '^https://t\.me/[^\s]+$' and char_length(telegram_ref_url) <= 513));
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
  if p_telegram_ref is not null
     and (p_telegram_ref !~ '^https://t\.me/[^\s]+$' or char_length(p_telegram_ref) > 513) then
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

commit;
