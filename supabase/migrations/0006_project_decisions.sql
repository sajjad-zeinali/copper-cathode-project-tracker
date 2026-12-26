-- ============================================================================
-- 0006_project_decisions.sql — additive Project Decisions Register.
--
-- Prerequisite: 0001_init.sql (and any later applied migrations).
-- Owner-approved additive migration; apply once to the intended project.
--
-- Owner-confirmed authorization decision:
--   Sajjad = Project Coordinator / Timekeeper.
--   The existing schema (0001_init.sql) had is_owner only; this migration adds
--   the smallest compatible role flag:
--     public.profiles.is_coordinator boolean not null default false
--   and initializes it to true for Sajjad's single profile only, identified by
--   the schema's unique username ('sajjad') plus display_name ('Sajjad') —
--   never by a guessed UUID and never inferred from is_owner.
--   Profile column-level UPDATE privileges remain (theme_preference,
--   display_name), so no member can self-grant the role.
--
-- Security model matches 0001_init.sql, with explicit SECURITY DEFINER hardening:
--   - RLS enabled on the new table; SELECT only for authenticated.
--   - No direct INSERT/UPDATE/DELETE grants to authenticated/anon.
--   - Both SECURITY DEFINER RPCs use search_path = '', schema-qualified object
--     references, auth.uid() actor identity, and an explicit check of the
--     database-stored is_coordinator flag (errcode 42501). is_owner alone does
--     NOT grant write access; Ali, Helia and Tahura stay read-only.
--   - EXECUTE revoked from PUBLIC, anon, service_role; granted to
--     authenticated only. Existing task RPCs, policies, and grants are
--     untouched.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Role flag + explicit Coordinator designation (Sajjad)
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists is_coordinator boolean not null default false;

-- Identify Sajjad by the unique username column (public.profiles.username is
-- text not null unique), cross-checked against display_name. Abort clearly if
-- the profile is missing or ambiguous rather than guessing a UUID or relying
-- on is_owner.
do $$
declare
  v_matches integer;
begin
  select count(*) into v_matches
    from public.profiles
   where lower(username) = 'sajjad';

  if v_matches <> 1 then
    raise exception
      'Coordinator setup aborted: expected exactly 1 profile with username ''sajjad'', found %. Verify public.profiles before applying.',
      v_matches using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.profiles
     where lower(username) = 'sajjad' and display_name = 'Sajjad'
  ) then
    raise exception
      'Coordinator setup aborted: username ''sajjad'' does not match display_name ''Sajjad''. Verify public.profiles before applying.'
      using errcode = 'P0001';
  end if;

  update public.profiles
     set is_coordinator = true
   where lower(username) = 'sajjad' and display_name = 'Sajjad';

  -- Keep every other member's flag false; ownership never implies coordination.
  update public.profiles
     set is_coordinator = false
   where lower(username) <> 'sajjad';

  if (select count(*) from public.profiles where is_coordinator = true) <> 1 then
    raise exception 'Coordinator setup aborted: expected exactly one coordinator profile'
      using errcode = 'P0001';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Decisions table
-- ---------------------------------------------------------------------------

create table public.project_decisions (
  decision_id    text primary key
                   check (char_length(btrim(decision_id)) > 0
                          and char_length(decision_id) <= 64
                          and decision_id = btrim(decision_id)),
  title          text not null
                   check (char_length(btrim(title)) > 0
                          and char_length(title) <= 200
                          and title = btrim(title)),
  description    text not null
                   check (char_length(btrim(description)) > 0
                          and description = btrim(description)),
  decision_date  date not null,
  created_at     timestamptz not null default pg_catalog.now(),
  updated_at     timestamptz not null default pg_catalog.now(),
  created_by     uuid references public.profiles (id)
);

create index project_decisions_order_idx
  on public.project_decisions (decision_date desc, decision_id asc);
create index project_decisions_created_by_idx
  on public.project_decisions (created_by);

-- Timestamps are server-owned: an edit always refreshes updated_at and can
-- never alter created_at, even via a privileged direct SQL UPDATE.
create or replace function public.set_project_decisions_audit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_at := old.created_at;
  -- clock_timestamp() advances even inside a transaction, so rapid edits
  -- always produce a newer updated_at than creation / prior edits.
  new.updated_at := pg_catalog.clock_timestamp();
  return new;
end;
$$;

create trigger project_decisions_set_audit
  before update on public.project_decisions
  for each row execute function public.set_project_decisions_audit();

-- ---------------------------------------------------------------------------
-- 3. RLS and privileges (deny by default; reads for all 4 members)
-- ---------------------------------------------------------------------------

alter table public.project_decisions enable row level security;

revoke all on public.project_decisions from public, anon, authenticated;
grant select on public.project_decisions to authenticated;

create policy project_decisions_select_authenticated
  on public.project_decisions for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- 4. Hardened write RPCs (Coordinator / Timekeeper only)
-- ---------------------------------------------------------------------------

create or replace function public.create_project_decision(
  p_decision_id   text,
  p_title         text,
  p_description   text,
  p_decision_date date
)
returns public.project_decisions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor        uuid := auth.uid();
  v_decision_id  text := pg_catalog.btrim(p_decision_id);
  v_title        text := pg_catalog.btrim(p_title);
  v_description  text := pg_catalog.btrim(p_description);
  v_row          public.project_decisions%rowtype;
begin
  if v_actor is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.profiles
     where id = v_actor and is_coordinator = true
  ) then
    raise exception 'only the Coordinator / Timekeeper may record project decisions'
      using errcode = '42501';
  end if;
  if v_decision_id is null or v_decision_id = '' or char_length(v_decision_id) > 64
     or v_decision_id !~ '^[A-Za-z0-9][A-Za-z0-9._-]*$' then
    raise exception 'decision ID is required (letters, numbers, dot, hyphen, underscore; max 64 characters)'
      using errcode = 'P0001';
  end if;
  if v_title is null or v_title = '' or char_length(v_title) > 200 then
    raise exception 'title is required (max 200 characters)' using errcode = 'P0001';
  end if;
  if v_description is null or v_description = '' then
    raise exception 'description is required' using errcode = 'P0001';
  end if;
  if p_decision_date is null then
    raise exception 'decision date is required' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.project_decisions where decision_id = v_decision_id) then
    raise exception 'decision ID % already exists', v_decision_id using errcode = '23505';
  end if;

  insert into public.project_decisions
    (decision_id, title, description, decision_date, created_by)
  values
    (v_decision_id, v_title, v_description, p_decision_date, v_actor)
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.update_project_decision(
  p_decision_id       text,
  p_new_decision_id   text,
  p_title             text,
  p_description       text,
  p_decision_date     date
)
returns public.project_decisions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor            uuid := auth.uid();
  v_new_decision_id  text := pg_catalog.btrim(p_new_decision_id);
  v_title            text := pg_catalog.btrim(p_title);
  v_description      text := pg_catalog.btrim(p_description);
  v_row              public.project_decisions%rowtype;
begin
  if v_actor is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.profiles
     where id = v_actor and is_coordinator = true
  ) then
    raise exception 'only the Coordinator / Timekeeper may record project decisions'
      using errcode = '42501';
  end if;
  if v_new_decision_id is null or v_new_decision_id = ''
     or char_length(v_new_decision_id) > 64
     or v_new_decision_id !~ '^[A-Za-z0-9][A-Za-z0-9._-]*$' then
    raise exception 'decision ID is required (letters, numbers, dot, hyphen, underscore; max 64 characters)'
      using errcode = 'P0001';
  end if;
  if v_title is null or v_title = '' or char_length(v_title) > 200 then
    raise exception 'title is required (max 200 characters)' using errcode = 'P0001';
  end if;
  if v_description is null or v_description = '' then
    raise exception 'description is required' using errcode = 'P0001';
  end if;
  if p_decision_date is null then
    raise exception 'decision date is required' using errcode = 'P0001';
  end if;

  select * into v_row
    from public.project_decisions
   where decision_id = p_decision_id
     for update;
  if not found then
    raise exception 'decision not found: %', p_decision_id using errcode = 'P0002';
  end if;
  if exists (
    select 1 from public.project_decisions
     where decision_id = v_new_decision_id
       and decision_id <> p_decision_id
  ) then
    raise exception 'decision ID % already exists', v_new_decision_id using errcode = '23505';
  end if;

  -- created_at / created_by are untouched; the BEFORE UPDATE trigger always
  -- refreshes updated_at and protects created_at.
  update public.project_decisions
     set decision_id   = v_new_decision_id,
         title         = v_title,
         description   = v_description,
         decision_date = p_decision_date
   where decision_id = p_decision_id
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.create_project_decision(text, text, text, date)
  from public, anon, service_role;
revoke all on function public.update_project_decision(text, text, text, text, date)
  from public, anon, service_role;
revoke all on function public.set_project_decisions_audit()
  from public, anon, authenticated, service_role;

grant execute on function public.create_project_decision(text, text, text, date)
  to authenticated;
grant execute on function public.update_project_decision(text, text, text, text, date)
  to authenticated;

notify pgrst, 'reload schema';

commit;
