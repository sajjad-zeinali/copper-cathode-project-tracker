-- ============================================================================
-- 0006_project_decisions_rollback.sql — exact reversal of 0006.
--
-- DESTRUCTIVE TO THE DECISIONS REGISTER: DROP TABLE public.project_decisions
-- permanently deletes every recorded decision and its history — there is no
-- automatic backup or restore path. It also drops both RPCs, the audit trigger,
-- the SELECT policy, and the public.profiles.is_coordinator flag (removing
-- Sajjad's coordinator designation), while leaving all existing task data and
-- profiles untouched.
-- Apply ONLY to a disposable/test project, or with explicit owner approval
-- after taking a verified backup of public.project_decisions. Never applied
-- by this task.
-- ============================================================================

begin;

drop trigger if exists project_decisions_set_audit on public.project_decisions;
drop function if exists public.set_project_decisions_audit();
drop function if exists public.create_project_decision(text, text, text, date);
drop function if exists public.update_project_decision(text, text, text, text, date);
drop policy if exists project_decisions_select_authenticated on public.project_decisions;
drop table if exists public.project_decisions;

alter table public.profiles drop column if exists is_coordinator;

notify pgrst, 'reload schema';

commit;
