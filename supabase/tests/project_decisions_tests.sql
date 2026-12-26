-- ============================================================================
-- Project Decisions Register — database authorization & behavior tests.
-- DISPOSABLE PROJECT ONLY. Run AFTER 0001_init.sql + 0006_project_decisions.sql.
-- The entire suite runs in one transaction and rolls back, so test decisions
-- never persist. Actor impersonation uses request.jwt.claims (auth.uid())
-- together with `set local role authenticated` so RLS, column privileges, and
-- EXECUTE privileges are exercised for real — not bypassed by superuser.
-- Not executed against production as part of this task.
-- ============================================================================

begin;

-- Test profiles without auth.users rows (test-only; never in migrations).
-- Ali deliberately carries is_owner = true with is_coordinator = false to
-- prove that ownership does NOT imply decision-writing permission.
set local session_replication_role = replica;
insert into public.profiles (id, username, display_name, is_owner, is_coordinator) values
  ('11111111-1111-1111-1111-111111111111', 'test-ali',    'Ali',    true,  false),
  ('22222222-2222-2222-2222-222222222222', 'test-helia',  'Helia',  false, false),
  ('33333333-3333-3333-3333-333333333333', 'test-sajjad', 'Sajjad', true,  true),
  ('44444444-4444-4444-4444-444444444444', 'test-tahura', 'Tahura', false, false)
on conflict (id) do nothing;
set local session_replication_role = origin;

-- ===========================================================================
-- A. Privilege boundaries & coordinator designation (catalog assertions)
-- ===========================================================================
do $$
begin
  if not pg_catalog.has_table_privilege('authenticated', 'public.project_decisions', 'SELECT')
     or pg_catalog.has_table_privilege('authenticated', 'public.project_decisions', 'INSERT')
     or pg_catalog.has_table_privilege('authenticated', 'public.project_decisions', 'UPDATE')
     or pg_catalog.has_table_privilege('authenticated', 'public.project_decisions', 'DELETE')
     or pg_catalog.has_table_privilege('anon', 'public.project_decisions', 'SELECT')
     or pg_catalog.has_table_privilege('anon', 'public.project_decisions', 'INSERT') then
    raise exception 'FAIL A1: project_decisions privilege boundary broken';
  end if;
  if pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'is_coordinator', 'UPDATE')
     or pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'is_owner', 'UPDATE')
     or pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'username', 'UPDATE')
     or pg_catalog.has_table_privilege('authenticated', 'public.profiles', 'INSERT') then
    raise exception 'FAIL A2: members can self-grant a role or alter profiles';
  end if;
  if not pg_catalog.has_function_privilege('authenticated', 'public.create_project_decision(text, text, text, date)', 'EXECUTE')
     or not pg_catalog.has_function_privilege('authenticated', 'public.update_project_decision(text, text, text, text, date)', 'EXECUTE')
     or pg_catalog.has_function_privilege('anon', 'public.create_project_decision(text, text, text, date)', 'EXECUTE')
     or pg_catalog.has_function_privilege('anon', 'public.update_project_decision(text, text, text, date)', 'EXECUTE')
     or pg_catalog.has_function_privilege('public', 'public.update_project_decision(text, text, text, text, date)', 'EXECUTE')
     or pg_catalog.has_function_privilege('service_role', 'public.create_project_decision(text, text, text, date)', 'EXECUTE') then
    raise exception 'FAIL A3: decision RPC execute privileges incorrect';
  end if;
  if (select count(*) from public.profiles where is_coordinator) <> 1
     or not exists (select 1 from public.profiles
                     where username = 'test-sajjad' and display_name = 'Sajjad' and is_coordinator) then
    raise exception 'FAIL A4: Sajjad is not the unique coordinator';
  end if;
  -- Existing task permissions are unchanged (0001_init.sql).
  if pg_catalog.has_table_privilege('authenticated', 'public.tasks', 'UPDATE')
     or pg_catalog.has_table_privilege('authenticated', 'public.tasks', 'INSERT')
     or pg_catalog.has_table_privilege('anon', 'public.tasks', 'SELECT')
     or not pg_catalog.has_function_privilege('authenticated', 'public.start_task(text)', 'EXECUTE')
     or pg_catalog.has_function_privilege('anon', 'public.start_task(text)', 'EXECUTE') then
    raise exception 'FAIL A5: existing task permissions changed';
  end if;
  raise notice 'PASS A: privilege boundaries, unique coordinator, task permissions unchanged';
end $$;

-- Run live RLS and RPC checks as the authenticated role (no superuser bypass).
set local role authenticated;

-- ===========================================================================
-- B. Read for all four; write for Sajjad only; owner flag is not enough
-- ===========================================================================
do $$
declare
  v_actor uuid;
  v_count integer;
begin
  foreach v_actor in array array[
    '11111111-1111-1111-1111-111111111111'::uuid, -- Ali (owner, NOT coordinator)
    '22222222-2222-2222-2222-222222222222'::uuid, -- Helia
    '33333333-3333-3333-3333-333333333333'::uuid, -- Sajjad (coordinator)
    '44444444-4444-4444-4444-444444444444'::uuid  -- Tahura
  ] loop
    perform pg_catalog.set_config('request.jwt.claims',
      pg_catalog.jsonb_build_object('sub', v_actor)::text, true);
    select count(*) into v_count from public.project_decisions;
    if v_count <> 0 then
      raise exception 'FAIL B0: member % saw unexpected decisions before creation', v_actor;
    end if;
  end loop;

  -- Ali: is_owner = true, is_coordinator = false -> cannot create or self-promote.
  perform pg_catalog.set_config('request.jwt.claims',
    pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  begin
    perform public.create_project_decision('DEC-999', 'Blocked', 'Should be refused', '2026-12-01');
    raise exception 'FAIL B1: owner without coordinator flag created a decision';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.profiles set is_coordinator = true
     where id = '11111111-1111-1111-1111-111111111111';
    raise exception 'FAIL B2: member self-promoted to coordinator';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.project_decisions (decision_id, title, description, decision_date)
    values ('DEC-999', 'Direct', 'Direct insert', '2026-12-01');
    raise exception 'FAIL B3: direct table insert succeeded';
  exception when insufficient_privilege then null;
  end;

  -- Helia and Tahura cannot create either.
  foreach v_actor in array array[
    '22222222-2222-2222-2222-222222222222'::uuid,
    '44444444-4444-4444-4444-444444444444'::uuid
  ] loop
    perform pg_catalog.set_config('request.jwt.claims',
      pg_catalog.jsonb_build_object('sub', v_actor)::text, true);
    begin
      perform public.create_project_decision('DEC-999', 'Blocked', 'Should be refused', '2026-12-01');
      raise exception 'FAIL B4: non-coordinator % created a decision', v_actor;
    exception when insufficient_privilege then null;
    end;
  end loop;

  -- Sajjad (Coordinator / Timekeeper) creates a trimmed decision.
  perform pg_catalog.set_config('request.jwt.claims',
    pg_catalog.jsonb_build_object('sub', '33333333-3333-3333-3333-333333333333')::text, true);
  perform public.create_project_decision('DEC-001', '  Use Telegram for decisions  ',
    '  All decisions are agreed unanimously in Telegram and recorded here.  ', '2026-12-01');

  if not exists (select 1 from public.project_decisions
                  where decision_id = 'DEC-001'
                    and title = 'Use Telegram for decisions'
                    and description = 'All decisions are agreed unanimously in Telegram and recorded here.'
                    and decision_date = '2026-12-01'
                    and created_by = '33333333-3333-3333-3333-333333333333') then
    raise exception 'FAIL B5: create did not persist trimmed values / creator';
  end if;

  -- All four authenticated members can now read the recorded decision.
  foreach v_actor in array array[
    '11111111-1111-1111-1111-111111111111'::uuid,
    '22222222-2222-2222-2222-222222222222'::uuid,
    '33333333-3333-3333-3333-333333333333'::uuid,
    '44444444-4444-4444-4444-444444444444'::uuid
  ] loop
    perform pg_catalog.set_config('request.jwt.claims',
      pg_catalog.jsonb_build_object('sub', v_actor)::text, true);
    select count(*) into v_count from public.project_decisions;
    if v_count <> 1 then
      raise exception 'FAIL B6: member % cannot read decisions', v_actor;
    end if;
  end loop;
  raise notice 'PASS B: all four read; only Sajjad writes; owner flag and self-promotion do not grant access';
end $$;

-- ===========================================================================
-- C. Validation and uniqueness (Sajjad)
-- ===========================================================================
do $$
begin
  perform pg_catalog.set_config('request.jwt.claims',
    pg_catalog.jsonb_build_object('sub', '33333333-3333-3333-3333-333333333333')::text, true);

  begin
    perform public.create_project_decision('DEC-002', '   ', 'Description', '2026-12-02');
    raise exception 'FAIL C1: whitespace-only title accepted';
  exception when raise_exception then null;
  end;
  begin
    perform public.create_project_decision('DEC-002', 'Title', '   ', '2026-12-02');
    raise exception 'FAIL C2: whitespace-only description accepted';
  exception when raise_exception then null;
  end;
  begin
    perform public.create_project_decision('   ', 'Title', 'Description', '2026-12-02');
    raise exception 'FAIL C3: whitespace-only ID accepted';
  exception when raise_exception then null;
  end;
  begin
    perform public.create_project_decision('DEC-002', 'Title', 'Description', null);
    raise exception 'FAIL C4: missing decision date accepted';
  exception when raise_exception then null;
  end;
  begin
    perform public.create_project_decision('DEC-001', 'Duplicate', 'Description', '2026-12-02');
    raise exception 'FAIL C5: duplicate decision ID accepted';
  exception when unique_violation then null;
  end;
  raise notice 'PASS C: required fields and unique decision IDs enforced';
end $$;

-- ===========================================================================
-- D. Edit: Sajjad only, ID change, unique check, automatic timestamps
-- ===========================================================================
do $$
declare
  v_actor uuid;
  v_created timestamptz;
  v_creator uuid;
  v_new_created timestamptz;
  v_new_updated timestamptz;
begin
  select created_at, created_by into v_created, v_creator
    from public.project_decisions where decision_id = 'DEC-001';

  foreach v_actor in array array[
    '11111111-1111-1111-1111-111111111111'::uuid, -- Ali (owner, not coordinator)
    '22222222-2222-2222-2222-222222222222'::uuid, -- Helia
    '44444444-4444-4444-4444-444444444444'::uuid  -- Tahura
  ] loop
    perform pg_catalog.set_config('request.jwt.claims',
      pg_catalog.jsonb_build_object('sub', v_actor)::text, true);
    begin
      perform public.update_project_decision('DEC-001', 'DEC-002', 'Hijacked', 'Not allowed', '2026-12-05');
      raise exception 'FAIL D1: non-coordinator % edited a decision', v_actor;
    exception when insufficient_privilege then null;
    end;
    begin
      update public.project_decisions set title = 'Direct edit'
       where decision_id = 'DEC-001';
      raise exception 'FAIL D2: direct table update succeeded';
    exception when insufficient_privilege then null;
    end;
  end loop;

  perform pg_catalog.set_config('request.jwt.claims',
    pg_catalog.jsonb_build_object('sub', '33333333-3333-3333-3333-333333333333')::text, true);

  begin
    perform public.update_project_decision('DEC-001', 'DEC-999', 'Clash', 'Not allowed', '2026-12-05');
    raise exception 'FAIL D3: duplicate ID accepted on edit';
  exception when unique_violation then null;
  end;

  perform pg_catalog.pg_sleep(0.01);
  perform public.update_project_decision('DEC-001', 'DEC-002', 'Updated title',
    'Updated description', '2026-12-05');

  select created_at, updated_at into v_new_created, v_new_updated
    from public.project_decisions where decision_id = 'DEC-002';

  if v_new_created is distinct from v_created
     or (select created_by from public.project_decisions where decision_id = 'DEC-002') is distinct from v_creator then
    raise exception 'FAIL D4: creation metadata changed on edit';
  end if;
  if v_new_updated <= v_created then
    raise exception 'FAIL D5: updated_at was not refreshed';
  end if;
  raise notice 'PASS D: Sajjad edits (incl. ID change), timestamps and creator preserved';
end $$;

-- ===========================================================================
-- E. Deterministic ordering (decision_date DESC, decision_id ASC)
-- ===========================================================================
do $$
declare
  v_ids text[];
begin
  perform pg_catalog.set_config('request.jwt.claims',
    pg_catalog.jsonb_build_object('sub', '33333333-3333-3333-3333-333333333333')::text, true);
  perform public.create_project_decision('DEC-010', 'Later', 'Desc', '2026-12-10');
  perform public.create_project_decision('DEC-003', 'Same day A', 'Desc', '2026-12-10');
  perform public.create_project_decision('DEC-004', 'Same day B', 'Desc', '2026-12-10');

  select pg_catalog.array_agg(decision_id order by decision_date desc, decision_id asc)
    into v_ids from public.project_decisions;

  if v_ids <> array['DEC-003', 'DEC-004', 'DEC-010', 'DEC-002']::text[] then
    raise exception 'FAIL E: unexpected order %', v_ids;
  end if;
  raise notice 'PASS E: deterministic ordering by date DESC, ID ASC';
end $$;

-- ===========================================================================
-- F. Anonymous access denied (RLS + EXECUTE)
-- ===========================================================================
reset role;
set local role anon;
do $$
begin
  begin
    perform 1 from public.project_decisions;
    raise exception 'FAIL F1: anon read succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.create_project_decision('DEC-999', 'Anon', 'Should fail', '2026-12-01');
    raise exception 'FAIL F2: anon create succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.update_project_decision('DEC-002', 'DEC-999', 'Anon', 'Should fail', '2026-12-01');
    raise exception 'FAIL F3: anon edit succeeded';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS F: anon denied reads and writes';
end $$;
reset role;

rollback;

-- ===========================================================================
-- Live role-based direct-write denial checks — run OUTSIDE the transaction
-- above on the disposable project (each expected to error or affect 0 rows):
--   set role authenticated; (request.jwt.claims sub = Ali / Helia / Tahura)
--   insert into public.project_decisions (...) values (...);
--     -> expect: permission denied for table project_decisions
--   update public.profiles set is_coordinator = true where id = <self>;
--     -> expect: permission denied for column is_coordinator
--   select * from public.project_decisions;
--     -> expect: succeeds for all 4 members
-- ===========================================================================
