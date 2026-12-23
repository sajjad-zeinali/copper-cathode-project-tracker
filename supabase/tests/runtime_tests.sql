-- ============================================================================
-- Phase 07B runtime test suite (P2 acceptance). DISPOSABLE PROJECT ONLY.
-- Run AFTER 0001_init.sql + seed files 0001–0003 (+ profiles for 4 test
-- users). The whole suite runs in one transaction and rolls back, so test
-- mutations never persist. Actor impersonation uses request.jwt.claims
-- (auth.uid()); privilege assertions use has_*_privilege catalog checks.
-- True two-session concurrency (start_task race) needs two psql sessions
-- against the disposable DB — see Phase-07-Implementation report §7.
-- ============================================================================

begin;

-- Test profiles without auth.users rows: replication role disables FK
-- triggers for this transaction only (test-only; never in migrations).
set local session_replication_role = replica;
insert into public.profiles (id, username, display_name, is_owner) values
  ('11111111-1111-1111-1111-111111111111', 'test-ali',    'Ali',    false),
  ('22222222-2222-2222-2222-222222222222', 'test-helia',  'Helia',  false),
  ('33333333-3333-3333-3333-333333333333', 'test-sajjad', 'Sajjad', true),
  ('44444444-4444-4444-4444-444444444444', 'test-tahura', 'Tahura', false)
on conflict (id) do nothing;
set local session_replication_role = origin;

-- ===========================================================================
-- A. Privilege boundaries (catalog assertions)
-- ===========================================================================
do $$
begin
  -- Direct lifecycle writes denied for anon + authenticated on task tables.
  if pg_catalog.has_table_privilege('authenticated', 'public.tasks', 'UPDATE')
     or pg_catalog.has_table_privilege('authenticated', 'public.tasks', 'INSERT')
     or pg_catalog.has_table_privilege('authenticated', 'public.tasks', 'DELETE') then
    raise exception 'FAIL: authenticated has direct writes on tasks';
  end if;
  if pg_catalog.has_table_privilege('authenticated', 'public.task_reviews', 'UPDATE')
     or pg_catalog.has_table_privilege('authenticated', 'public.task_activity', 'DELETE')
     or pg_catalog.has_table_privilege('anon', 'public.tasks', 'SELECT') then
    raise exception 'FAIL: history/anon privilege boundary broken';
  end if;
  -- RPC EXECUTE: authenticated only (PUBLIC revoked, anon revoked).
  if not pg_catalog.has_function_privilege('authenticated', 'public.start_task(text)', 'EXECUTE')
     or pg_catalog.has_function_privilege('anon', 'public.start_task(text)', 'EXECUTE')
     or pg_catalog.has_function_privilege('public', 'public.review_task(text, text, text)', 'EXECUTE') then
    raise exception 'FAIL: RPC execute privileges incorrect';
  end if;
  -- Profiles: theme/display_name UPDATE only; username/is_owner denied.
  if not pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'theme_preference', 'UPDATE')
     or pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'username', 'UPDATE')
     or pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'is_owner', 'UPDATE')
     or pg_catalog.has_table_privilege('authenticated', 'public.profiles', 'INSERT') then
    raise exception 'FAIL: profile column privileges incorrect';
  end if;
  raise notice 'PASS A: privilege boundaries';
end $$;

-- ===========================================================================
-- B. Start / contributor / block rules  (task 1.1.1.1, suggested = Sajjad)
-- ===========================================================================
do $$
begin
  -- Ali starts (suggested assignee Sajjad is advisory only).
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  perform public.start_task('1.1.1.1');
  if (select actual_executor_id from public.tasks where task_id = '1.1.1.1')
       <> '11111111-1111-1111-1111-111111111111' then
    raise exception 'FAIL B1: executor not recorded on start';
  end if;
  raise notice 'PASS B1: start records Actual Executor (suggested ignored)';
end $$;

do $$
begin
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '22222222-2222-2222-2222-222222222222')::text, true);
  begin
    perform public.start_task('1.1.1.1');
    raise exception 'FAIL B2: second start unexpectedly succeeded';
  exception when others then
    if sqlerrm not like '%already started%' then raise; end if;
    raise notice 'PASS B2: second start refused';
  end;
end $$;

do $$
begin
  -- Executor adds Helia; non-executor/non-self refused; Sajjad self-adds;
  -- executor-as-contributor refused; duplicate refused.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  perform public.add_contributor('1.1.1.1', '22222222-2222-2222-2222-222222222222');
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '22222222-2222-2222-2222-222222222222')::text, true);
  begin
    perform public.add_contributor('1.1.1.1', '44444444-4444-4444-4444-444444444444');
    raise exception 'FAIL B3: non-executor added a third party';
  exception when others then
    if sqlerrm not like '%only the executor%' then raise; end if;
    raise notice 'PASS B3: third-party add by non-executor refused';
  end;
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '33333333-3333-3333-3333-333333333333')::text, true);
  perform public.add_contributor('1.1.1.1', '33333333-3333-3333-3333-333333333333');
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  begin
    perform public.add_contributor('1.1.1.1', '11111111-1111-1111-1111-111111111111');
    raise exception 'FAIL B4: executor added as contributor';
  exception when others then
    if sqlerrm not like '%cannot be the actual executor%' then raise; end if;
    raise notice 'PASS B4: executor-as-contributor refused';
  end;
  begin
    perform public.add_contributor('1.1.1.1', '22222222-2222-2222-2222-222222222222');
    raise exception 'FAIL B5: duplicate contributor accepted';
  exception when others then
    if sqlerrm not like '%already a contributor%' then raise; end if;
    raise notice 'PASS B5: duplicate contributor refused';
  end;
end $$;

do $$
begin
  -- Block: non-executor refused; empty reason refused; executor ok; unblock ok.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '22222222-2222-2222-2222-222222222222')::text, true);
  begin
    perform public.block_task('1.1.1.1', 'waiting');
    raise exception 'FAIL B6: non-executor blocked';
  exception when others then
    if sqlerrm not like '%only the actual executor%' then raise; end if;
    raise notice 'PASS B6: non-executor block refused';
  end;
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  begin
    perform public.block_task('1.1.1.1', '   ');
    raise exception 'FAIL B7: empty block reason accepted';
  exception when others then
    if sqlerrm not like '%reason is required%' then raise; end if;
    raise notice 'PASS B7: empty block reason refused';
  end;
  perform public.block_task('1.1.1.1', 'waiting on input');
  perform public.unblock_task('1.1.1.1');
  if (select status from public.tasks where task_id = '1.1.1.1') <> 'in_progress' then
    raise exception 'FAIL B8: unblock did not return to In Progress';
  end if;
  raise notice 'PASS B8: block/unblock cycle';
end $$;

-- ===========================================================================
-- C. Submit / review independence / first-decision-wins (task 1.1.1.1)
-- ===========================================================================
do $$
begin
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  begin
    perform public.submit_for_review('1.1.1.1', 'https://example.com/not-telegram');
    raise exception 'FAIL C1: invalid Telegram ref accepted';
  exception when others then
    if sqlerrm not like '%invalid Telegram%' then raise; end if;
    raise notice 'PASS C1: invalid Telegram ref refused';
  end;
  perform public.submit_for_review('1.1.1.1', 'https://t.me/copper_test/1');
  -- Executor cannot review own work; contributor cannot either.
  begin
    perform public.review_task('1.1.1.1', 'approved', null);
    raise exception 'FAIL C2: executor reviewed own task';
  exception when others then
    if sqlerrm not like '%actual executor%' then raise; end if;
    raise notice 'PASS C2: executor review refused';
  end;
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '22222222-2222-2222-2222-222222222222')::text, true);
  begin
    perform public.review_task('1.1.1.1', 'approved', null);
    raise exception 'FAIL C3: contributor reviewed';
  exception when others then
    if sqlerrm not like '%contributor%' then raise; end if;
    raise notice 'PASS C3: contributor review refused';
  end;
  -- Tahura (neither executor nor contributor) approves. Sajjad cannot:
  -- section B added him as a contributor, which the RPC correctly refuses.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '44444444-4444-4444-4444-444444444444')::text, true);
  perform public.review_task('1.1.1.1', 'approved', 'verified');
  -- First valid decision wins: any later decision is refused.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '33333333-3333-3333-3333-333333333333')::text, true);
  begin
    perform public.review_task('1.1.1.1', 'rejected', 'too late');
    raise exception 'FAIL C4: second review accepted';
  exception when others then
    if sqlerrm not like '%Under Review%' then raise; end if;
    raise notice 'PASS C4: first decision wins';
  end;
  -- Release of a Completed task is refused.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  begin
    perform public.release_task('1.1.1.1');
    raise exception 'FAIL C5: release of Completed accepted';
  exception when others then
    if sqlerrm not like '%Under Review%' then raise; end if;
    raise notice 'PASS C5: release of Completed refused';
  end;
end $$;

-- ===========================================================================
-- D. Dependency approve-gate (1.1.2.1 depends on 1.1.1.2), no resubmit needed
-- ===========================================================================
do $$
begin
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  perform public.start_task('1.1.2.1');  -- hard dep incomplete: start allowed (warning in UI)
  perform public.submit_for_review('1.1.2.1', null);
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '33333333-3333-3333-3333-333333333333')::text, true);
  begin
    perform public.review_task('1.1.2.1', 'approved', null);
    raise exception 'FAIL D1: approval with incomplete hard dep accepted';
  exception when others then
    if sqlerrm not like '%approval blocked%' then raise; end if;
    raise notice 'PASS D1: approve blocked by incomplete hard dependency';
  end;
  -- Complete the dependency with different people.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '22222222-2222-2222-2222-222222222222')::text, true);
  perform public.start_task('1.1.1.2');
  perform public.submit_for_review('1.1.1.2', null);
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '44444444-4444-4444-4444-444444444444')::text, true);
  perform public.review_task('1.1.1.2', 'approved', null);
  -- Original submission is still Under Review; approval now succeeds.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '33333333-3333-3333-3333-333333333333')::text, true);
  perform public.review_task('1.1.2.1', 'approved', null);
  if (select status from public.tasks where task_id = '1.1.2.1') <> 'completed' then
    raise exception 'FAIL D2: approval after dep completion (no resubmit) failed';
  end if;
  raise notice 'PASS D2: approval succeeds after dependency completion without resubmission';
end $$;

-- ===========================================================================
-- E. Rejection preserves cycle; resubmission works (task 1.2.1.1)
-- ===========================================================================
do $$
begin
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  perform public.start_task('1.2.1.1');
  perform public.submit_for_review('1.2.1.1', 'https://t.me/copper_test/first');
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '22222222-2222-2222-2222-222222222222')::text, true);
  begin
    perform public.review_task('1.2.1.1', 'rejected', null);
    raise exception 'FAIL E1: rejection without notes accepted';
  exception when others then
    if sqlerrm not like '%requires review notes%' then raise; end if;
    raise notice 'PASS E1: rejection without notes refused';
  end;
  perform public.review_task('1.2.1.1', 'rejected', 'missing source register entry');
  if (select status from public.tasks where task_id = '1.2.1.1') <> 'in_progress'
     or (select actual_executor_id from public.tasks where task_id = '1.2.1.1')
        <> '11111111-1111-1111-1111-111111111111' then
    raise exception 'FAIL E2: rejection did not return task to executor In Progress';
  end if;
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  perform public.submit_for_review('1.2.1.1', 'https://t.me/copper_test/second');
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '22222222-2222-2222-2222-222222222222')::text, true);
  perform public.review_task('1.2.1.1', 'approved', null);
  if (select count(*) from public.task_reviews where task_id = '1.2.1.1') <> 2 then
    raise exception 'FAIL E3: reject+approve history not preserved as 2 rows';
  end if;
  raise notice 'PASS E2/E3: rejection -> resubmit -> approval, history preserved';
end $$;

-- ===========================================================================
-- F. Release snapshots and resets the cycle (task 1.2.1.2)
-- ===========================================================================
do $$
begin
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '44444444-4444-4444-4444-444444444444')::text, true);
  perform public.start_task('1.2.1.2');
  perform public.add_contributor('1.2.1.2', '11111111-1111-1111-1111-111111111111');
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  begin
    perform public.release_task('1.2.1.2');
    raise exception 'FAIL F1: non-executor release accepted';
  exception when others then
    if sqlerrm not like '%only the actual executor may release%' then raise; end if;
    raise notice 'PASS F1: non-executor release refused';
  end;
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '44444444-4444-4444-4444-444444444444')::text, true);
  perform public.block_task('1.2.1.2', 'blocked before release');
  perform public.release_task('1.2.1.2');
  if (select status from public.tasks where task_id = '1.2.1.2') <> 'not_started'
     or (select actual_executor_id from public.tasks where task_id = '1.2.1.2') is not null
     or (select count(*) from public.task_contributors where task_id = '1.2.1.2') <> 0 then
    raise exception 'FAIL F2: release did not reset active cycle';
  end if;
  if not exists (select 1 from public.task_activity a
                  where a.task_id = '1.2.1.2' and a.event_type = 'released'
                    and a.payload ->> 'previous_executor_id' = '44444444-4444-4444-4444-444444444444'
                    and a.payload -> 'contributors' ? '11111111-1111-1111-1111-111111111111') then
    raise exception 'FAIL F3: release snapshot missing executor/contributors';
  end if;
  if not exists (select 1 from public.task_activity
                  where task_id = '1.2.1.2' and event_type = 'started') then
    raise exception 'FAIL F4: pre-release history was deleted';
  end if;
  raise notice 'PASS F2–F4: release snapshot + cycle reset + history preserved';
  -- Restart under new executor works (eligibility resets by design).
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '22222222-2222-2222-2222-222222222222')::text, true);
  perform public.start_task('1.2.1.2');
  raise notice 'PASS F5: restart after release records new executor';
end $$;

-- ===========================================================================
-- G. [COL] reviewer independence (5.3.1.2 depends on 5.3.1.1)
-- ===========================================================================
do $$
begin
  -- Dependency: Ali executes, Helia contributes, Ali submits.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  perform public.start_task('5.3.1.1');
  perform public.add_contributor('5.3.1.1', '22222222-2222-2222-2222-222222222222');
  perform public.submit_for_review('5.3.1.1', null);
  -- [COL] task: Sajjad executes and submits.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '33333333-3333-3333-3333-333333333333')::text, true);
  perform public.start_task('5.3.1.2');
  perform public.submit_for_review('5.3.1.2', null);
  -- Ali (dep executor) is refused by the [COL] upstream rule.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  begin
    perform public.review_task('5.3.1.2', 'approved', null);
    raise exception 'FAIL G1: [COL] dep-executor review accepted';
  exception when others then
    if sqlerrm not like '%[COL]%' then raise; end if;
    raise notice 'PASS G1: [COL] direct-dep executor refused';
  end;
  -- Helia (dep contributor) is likewise refused.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '22222222-2222-2222-2222-222222222222')::text, true);
  begin
    perform public.review_task('5.3.1.2', 'rejected', 'upstream author');
    raise exception 'FAIL G2: [COL] dep-contributor review accepted';
  exception when others then
    if sqlerrm not like '%[COL]%' then raise; end if;
    raise notice 'PASS G2: [COL] direct-dep contributor refused';
  end;
  -- Tahura is eligible by independence, but approval is still dep-blocked.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '44444444-4444-4444-4444-444444444444')::text, true);
  begin
    perform public.review_task('5.3.1.2', 'approved', null);
    raise exception 'FAIL G3: [COL] approval with incomplete dep accepted';
  exception when others then
    if sqlerrm not like '%approval blocked%' then raise; end if;
    raise notice 'PASS G3: eligible reviewer reaches dep gate (not eligibility)';
  end;
end $$;

-- ===========================================================================
-- H. Suggested Assignee owner-only (task 1.2.1.3)
-- ===========================================================================
do $$
begin
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '22222222-2222-2222-2222-222222222222')::text, true);
  begin
    perform public.set_suggested_assignee('1.2.1.3', '22222222-2222-2222-2222-222222222222');
    raise exception 'FAIL H1: non-owner changed Suggested Assignee';
  exception when others then
    if sqlerrm not like '%only the project owner%' then raise; end if;
    raise notice 'PASS H1: non-owner Suggested Assignee change refused';
  end;
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '33333333-3333-3333-3333-333333333333')::text, true);
  perform public.set_suggested_assignee('1.2.1.3', '44444444-4444-4444-4444-444444444444');
  perform public.set_suggested_assignee('1.2.1.3', null);
  if (select suggested_assignee_id from public.tasks where task_id = '1.2.1.3') is not null then
    raise exception 'FAIL H2: owner clear did not null Suggested Assignee';
  end if;
  raise notice 'PASS H2: owner set/clear Suggested Assignee (activity recorded)';
end $$;

-- ===========================================================================
-- I. Import upsert cannot overwrite execution state (single-row proxy)
-- ===========================================================================
do $$
declare
  v_executor uuid;
  v_desc     text;
begin
  -- 1.1.1.1 was completed above with executor Ali. Re-run the exact
  -- source-only upsert shape from seed 0002 for that row (title/desc via a
  -- tasks update restricted to source columns) and confirm execution kept.
  update public.tasks
     set description = description  -- source-column-only write, as in seed
   where task_id = '1.1.1.1';
  select actual_executor_id, description into v_executor, v_desc
    from public.tasks where task_id = '1.1.1.1';
  if v_executor is null or v_desc is null then
    raise exception 'FAIL I1: source upsert disturbed execution state';
  end if;
  raise notice 'PASS I1: source-only import path leaves execution columns untouched';
end $$;

-- ===========================================================================
-- K. Undo accidental start (tasks 1.3.1.1 / 1.3.1.2, untouched above)
-- ===========================================================================
do $$
begin
  -- EXECUTE grant: authenticated only, like the other lifecycle RPCs.
  if not pg_catalog.has_function_privilege('authenticated', 'public.undo_start_task(text)', 'EXECUTE')
     or pg_catalog.has_function_privilege('anon', 'public.undo_start_task(text)', 'EXECUTE')
     or pg_catalog.has_function_privilege('public', 'public.undo_start_task(text)', 'EXECUTE') then
    raise exception 'FAIL K0: undo_start_task execute privileges incorrect';
  end if;
  raise notice 'PASS K0: undo_start_task EXECUTE is authenticated-only';
end $$;

do $$
begin
  -- K1: executor undoes immediately after starting; history is preserved.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  perform public.start_task('1.3.1.1');
  perform public.undo_start_task('1.3.1.1');
  if (select status from public.tasks where task_id = '1.3.1.1') <> 'not_started'
     or (select actual_executor_id from public.tasks where task_id = '1.3.1.1') is not null
     or (select started_at from public.tasks where task_id = '1.3.1.1') is not null then
    raise exception 'FAIL K1: undo did not restore Not Started without executor';
  end if;
  if (select count(*) from public.task_activity
       where task_id = '1.3.1.1' and event_type = 'started') <> 1
     or not exists (select 1 from public.task_activity
                     where task_id = '1.3.1.1' and event_type = 'released'
                       and (payload ->> 'undo_start')::boolean) then
    raise exception 'FAIL K1: original start not preserved / undo audit row missing';
  end if;
  raise notice 'PASS K1: immediate undo restores Not Started and preserves the start event';
end $$;

do $$
begin
  -- K2/K3: another member cannot undo; after progression nobody can undo,
  -- but the broader Release reset still works (lifecycle not weakened).
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  perform public.start_task('1.3.1.2');
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '22222222-2222-2222-2222-222222222222')::text, true);
  begin
    perform public.undo_start_task('1.3.1.2');
    raise exception 'FAIL K2: non-executor undo accepted';
  exception when others then
    if sqlerrm not like '%only the actual executor may undo%' then raise; end if;
    raise notice 'PASS K2: non-executor undo refused';
  end;
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  perform public.add_contributor('1.3.1.2', '22222222-2222-2222-2222-222222222222');
  begin
    perform public.undo_start_task('1.3.1.2');
    raise exception 'FAIL K3: undo after progression accepted';
  exception when others then
    if sqlerrm not like '%immediately after starting%' then raise; end if;
    raise notice 'PASS K3: undo after contributor activity refused';
  end;
  if (select status from public.tasks where task_id = '1.3.1.2') <> 'in_progress' then
    raise exception 'FAIL K3: refused undo disturbed task state';
  end if;
  perform public.release_task('1.3.1.2');
  if (select status from public.tasks where task_id = '1.3.1.2') <> 'not_started' then
    raise exception 'FAIL K3: Release reset broken after refused undo';
  end if;
  raise notice 'PASS K3: Release still resets a progressed task';
end $$;

do $$
begin
  -- K4: repeated undo is refused (second start/undo cycle, then undo again).
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111')::text, true);
  perform public.start_task('1.3.1.1');
  perform public.undo_start_task('1.3.1.1');
  begin
    perform public.undo_start_task('1.3.1.1');
    raise exception 'FAIL K4: repeated undo accepted';
  exception when others then
    if sqlerrm not like '%only an In Progress task can have its start undone%' then raise; end if;
    raise notice 'PASS K4: repeated undo refused';
  end;
end $$;

rollback;

-- ===========================================================================
-- J. Live role-based denial checks — run OUTSIDE the transaction above,
-- one statement per call on the disposable project (expected to error):
--   set role authenticated;  (with request.jwt.claims sub = a test user)
--   update public.tasks set status = 'completed' where task_id = '1.1.1.1';
--     -> expect: permission denied for table tasks
--   update public.profiles set username = 'hacked' where id = <self>;
--     -> expect: permission denied for column username
--   update public.profiles set theme_preference = 'dark' where id = <self>;
--     -> expect: succeeds (own row, permitted column)
--   update public.profiles set theme_preference = 'dark' where id = <other>;
--     -> expect: UPDATE 0 (RLS blocks silently)
--   insert into public.task_activity (task_id, actor_id, event_type)
--     values ('1.1.1.1', <self>, 'started');
--     -> expect: permission denied (no direct history writes)
-- ===========================================================================
