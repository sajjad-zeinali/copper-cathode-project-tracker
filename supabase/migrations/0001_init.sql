-- ============================================================================
-- Copper Project tracker — 0001_init.sql (Phase 05C §2–§5, Phase 07B P2)
-- Apply ONLY to the owner-confirmed disposable/test project first.
-- Verify the project ref/name in the Supabase Dashboard before pasting or
-- applying. Production application requires separate explicit owner
-- authorisation (05C P9 gate) — this file is not that authorisation.
--
-- Model: 7 tables, RLS on every table, no direct lifecycle writes for
-- authenticated users, 8 SECURITY DEFINER RPCs with search_path = ''.
-- service_role is used nowhere. Actor identity is always auth.uid().
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.wbs_nodes (
  node_id       text primary key,
  title         text not null,
  -- L1/L2/L3 headings, PARENT = 10 non-executable headings, L4 = executable
  -- task nodes (is_executable distinguishes them; preserves source levels).
  level         text not null check (level in ('L1', 'L2', 'L3', 'PARENT', 'L4')),
  parent_id     text references public.wbs_nodes (node_id),
  sort_order    integer not null,
  is_executable boolean not null default false
);

create table public.profiles (
  id               uuid primary key references auth.users (id) on delete cascade,
  username         text not null unique check (username ~ '^[A-Za-z0-9_.-]{3,64}$'),
  display_name     text not null check (char_length(btrim(display_name)) > 0),
  is_owner         boolean not null default false,
  theme_preference text not null default 'system'
                     check (theme_preference in ('light', 'dark', 'system')),
  created_at       timestamptz not null default pg_catalog.now()
);

create table public.tasks (
  task_id                  text primary key references public.wbs_nodes (node_id),
  -- Source columns (verbatim from PHASE-04-UPDATED-WBS.md; set only by import)
  description              text not null default '',
  expected_output          text not null default '',
  definition_of_done       text not null default '',
  inputs_text              text not null default '',
  conditional_inputs_text  text not null default '',
  skills                   text not null default '',
  complexity               text not null default '',
  map_ref                  text not null default '',
  collaboration_text       text not null default '',
  gate_text                text not null default '',
  tags                     text[] not null default '{}'::text[],
  effort_low               numeric(6, 2) not null check (effort_low >= 0),
  effort_most_likely       numeric(6, 2) not null check (effort_most_likely >= 0),
  effort_high              numeric(6, 2) not null check (effort_high >= 0),
  effort_expected          numeric(6, 2) not null check (effort_expected >= 0),
  effort_provisional       boolean not null default false,
  category_l1              text not null,
  -- Execution columns (set only by RPCs; unreachable by import)
  status                   text not null default 'not_started'
                             check (status in ('not_started', 'in_progress', 'blocked', 'under_review', 'completed')),
  actual_executor_id       uuid references public.profiles (id),
  suggested_assignee_id    uuid references public.profiles (id),
  reviewer_id              uuid references public.profiles (id),
  blocked_reason           text,
  telegram_ref_url         text check (
                             telegram_ref_url is null
                             or (telegram_ref_url ~ '^https://t\.me/[^\s]+$'
                                 and char_length(telegram_ref_url) <= 513)),
  started_at               timestamptz,
  submitted_at             timestamptz,
  completed_at             timestamptz,
  check (effort_low <= effort_most_likely and effort_most_likely <= effort_high),
  -- PERT within rounding tolerance. An exact round(...,1) equality check is
  -- incompatible with two source rows whose stored Expected uses half-even
  -- rounding (1.2.1.1 / 1.2.1.2: 1.25 stored as 1.2); tolerance <=0.06 covers
  -- 1-decimal rounding while still catching real inconsistencies.
  check (pg_catalog.abs(
           effort_expected - (effort_low + 4 * effort_most_likely + effort_high) / 6) <= 0.06),
  check (status not in ('under_review', 'completed') or actual_executor_id is not null),
  check (status <> 'completed' or (reviewer_id is not null and completed_at is not null)),
  check (status <> 'blocked' or (blocked_reason is not null and btrim(blocked_reason) <> ''))
);

create table public.task_dependencies (
  task_id             text not null references public.tasks (task_id),
  depends_on_task_id  text not null references public.tasks (task_id),
  is_conditional      boolean not null default false,
  primary key (task_id, depends_on_task_id),
  check (task_id <> depends_on_task_id)
);

create table public.task_contributors (
  task_id  text not null references public.tasks (task_id),
  user_id  uuid not null references public.profiles (id),
  added_at timestamptz not null default pg_catalog.now(),
  added_by uuid references public.profiles (id),
  primary key (task_id, user_id)
);

create table public.task_reviews (
  id                      bigint generated always as identity primary key,
  task_id                 text not null references public.tasks (task_id),
  reviewer_id             uuid not null references public.profiles (id),
  decision                text not null check (decision in ('approved', 'rejected')),
  notes                   text,
  telegram_ref_at_review  text,
  cycle_no                integer not null check (cycle_no > 0),
  created_at              timestamptz not null default pg_catalog.now(),
  unique (task_id, cycle_no)
);

create table public.task_activity (
  id         bigint generated always as identity primary key,
  task_id    text not null references public.tasks (task_id),
  actor_id   uuid not null references public.profiles (id),
  event_type text not null check (event_type in (
               'started', 'contributor_added', 'blocked', 'unblocked', 'released',
               'submitted_for_review', 'review_approved', 'review_rejected',
               'suggested_assignee_changed')),
  details    text,
  payload    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default pg_catalog.now()
);

create index tasks_status_idx                 on public.tasks (status);
create index tasks_actual_executor_idx        on public.tasks (actual_executor_id);
create index tasks_suggested_assignee_idx     on public.tasks (suggested_assignee_id);
create index tasks_category_l1_idx            on public.tasks (category_l1);
create index wbs_nodes_parent_sort_idx        on public.wbs_nodes (parent_id, sort_order);
create index task_dependencies_depends_on_idx on public.task_dependencies (depends_on_task_id);
create index task_contributors_user_idx       on public.task_contributors (user_id);
create index task_reviews_task_created_idx    on public.task_reviews (task_id, created_at);
create index task_activity_task_created_idx   on public.task_activity (task_id, created_at);
-- FK coverage indexes (advisor unindexed_foreign_keys; added in 0004 for
-- already-applied projects, folded into this source for fresh installs).
create index tasks_reviewer_idx               on public.tasks (reviewer_id);
create index task_activity_actor_idx          on public.task_activity (actor_id);
create index task_contributors_added_by_idx   on public.task_contributors (added_by);
create index task_reviews_reviewer_idx        on public.task_reviews (reviewer_id);

-- ---------------------------------------------------------------------------
-- Row level security: enabled everywhere, deny by default.
-- Authenticated members may SELECT the project data. No INSERT/UPDATE/DELETE
-- policies or grants exist for authenticated/anon on task-domain tables:
-- all writes go through the RPCs below. History tables are append-only
-- (written only inside those RPC transactions).
-- ---------------------------------------------------------------------------

alter table public.wbs_nodes          enable row level security;
alter table public.profiles           enable row level security;
alter table public.tasks              enable row level security;
alter table public.task_dependencies  enable row level security;
alter table public.task_contributors  enable row level security;
alter table public.task_reviews       enable row level security;
alter table public.task_activity      enable row level security;

revoke all on public.wbs_nodes, public.profiles, public.tasks,
  public.task_dependencies, public.task_contributors, public.task_reviews,
  public.task_activity
  from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;

grant select on public.wbs_nodes, public.profiles, public.tasks,
  public.task_dependencies, public.task_contributors, public.task_reviews,
  public.task_activity
  to authenticated;

-- Profiles: users may update only their own row, and only the two permitted
-- columns (column-level privileges; no trigger — 05C §3.1). INSERT/DELETE
-- remain revoked: profile rows are created by the owner (SQL Editor snippet).
revoke update on public.profiles from public, anon, authenticated;
grant update (theme_preference, display_name) on public.profiles to authenticated;

create policy wbs_nodes_select_authenticated
  on public.wbs_nodes for select to authenticated using (true);
create policy tasks_select_authenticated
  on public.tasks for select to authenticated using (true);
create policy task_dependencies_select_authenticated
  on public.task_dependencies for select to authenticated using (true);
create policy task_contributors_select_authenticated
  on public.task_contributors for select to authenticated using (true);
create policy task_reviews_select_authenticated
  on public.task_reviews for select to authenticated using (true);
create policy task_activity_select_authenticated
  on public.task_activity for select to authenticated using (true);
create policy profiles_select_authenticated
  on public.profiles for select to authenticated using (true);
create policy profiles_update_own
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Lifecycle RPCs (05C §4–§5). All SECURITY DEFINER, search_path = '',
-- schema-qualified, actor = auth.uid(), task row locked FOR UPDATE.
-- EXECUTE is revoked from PUBLIC/anon and granted to authenticated only
-- (revoking PUBLIC alone is insufficient on Supabase).
-- ---------------------------------------------------------------------------

create or replace function public.start_task(p_task_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_task  public.tasks%rowtype;
  v_rows  integer;
begin
  if v_actor is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select * into v_task from public.tasks where task_id = p_task_id for update;
  if not found then
    raise exception 'task not found: %', p_task_id using errcode = 'P0002';
  end if;
  if v_task.status <> 'not_started' or v_task.actual_executor_id is not null then
    raise exception 'task % already started (status %, executor %)',
      p_task_id, v_task.status, v_task.actual_executor_id using errcode = 'P0001';
  end if;
  update public.tasks
     set actual_executor_id = v_actor,
         status = 'in_progress',
         started_at = pg_catalog.now(),
         submitted_at = null,
         blocked_reason = null,
         telegram_ref_url = null
   where task_id = p_task_id and status = 'not_started' and actual_executor_id is null;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'task % concurrently started by another member', p_task_id using errcode = 'P0001';
  end if;
  insert into public.task_activity (task_id, actor_id, event_type, details, payload)
  values (p_task_id, v_actor, 'started', null,
          pg_catalog.jsonb_build_object('actual_executor_id', v_actor,
                                        'suggested_assignee_id', v_task.suggested_assignee_id));
end;
$$;

create or replace function public.add_contributor(p_task_id text, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_task  public.tasks%rowtype;
  v_rows  integer;
begin
  if v_actor is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select * into v_task from public.tasks where task_id = p_task_id for update;
  if not found then
    raise exception 'task not found: %', p_task_id using errcode = 'P0002';
  end if;
  if v_task.status not in ('in_progress', 'blocked') then
    raise exception 'contributors can only be added while task is In Progress or Blocked (status %)',
      v_task.status using errcode = 'P0001';
  end if;
  if v_task.actual_executor_id is distinct from v_actor and p_user_id is distinct from v_actor then
    raise exception 'only the executor or the contributor themselves may add a contributor'
      using errcode = '42501';
  end if;
  if p_user_id = v_task.actual_executor_id then
    raise exception 'contributor cannot be the actual executor' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'contributor profile not found: %', p_user_id using errcode = 'P0002';
  end if;
  insert into public.task_contributors (task_id, user_id, added_by)
  values (p_task_id, p_user_id, v_actor)
  on conflict (task_id, user_id) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    raise exception 'user % is already a contributor to %', p_user_id, p_task_id using errcode = 'P0001';
  end if;
  insert into public.task_activity (task_id, actor_id, event_type, details, payload)
  values (p_task_id, v_actor, 'contributor_added', null,
          pg_catalog.jsonb_build_object('contributor_id', p_user_id, 'added_by', v_actor));
end;
$$;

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

revoke execute on function public.start_task(text)                    from public, anon;
revoke execute on function public.add_contributor(text, uuid)         from public, anon;
revoke execute on function public.block_task(text, text)              from public, anon;
revoke execute on function public.unblock_task(text)                  from public, anon;
revoke execute on function public.release_task(text)                  from public, anon;
revoke execute on function public.submit_for_review(text, text)       from public, anon;
revoke execute on function public.review_task(text, text, text)       from public, anon;
revoke execute on function public.set_suggested_assignee(text, uuid)  from public, anon;

grant execute on function public.start_task(text)                    to authenticated;
grant execute on function public.add_contributor(text, uuid)         to authenticated;
grant execute on function public.block_task(text, text)              to authenticated;
grant execute on function public.unblock_task(text)                  to authenticated;
grant execute on function public.release_task(text)                  to authenticated;
grant execute on function public.submit_for_review(text, text)       to authenticated;
grant execute on function public.review_task(text, text, text)       to authenticated;
grant execute on function public.set_suggested_assignee(text, uuid)  to authenticated;

notify pgrst, 'reload schema';

commit;
