-- 0004_fk_indexes.sql — cover remaining foreign keys with indexes
-- (Supabase advisor: unindexed_foreign_keys, performance/info).
-- Also folded into 0001_init.sql for fresh installs.

begin;

create index if not exists tasks_reviewer_idx
  on public.tasks (reviewer_id);
create index if not exists task_activity_actor_idx
  on public.task_activity (actor_id);
create index if not exists task_contributors_added_by_idx
  on public.task_contributors (added_by);
create index if not exists task_reviews_reviewer_idx
  on public.task_reviews (reviewer_id);

commit;
