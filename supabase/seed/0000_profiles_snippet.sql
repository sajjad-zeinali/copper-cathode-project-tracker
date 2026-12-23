-- ============================================================================
-- Profiles snippet (owner-applied, 05C §8 step 3) — TEMPLATE, fill placeholders.
-- Prerequisite: the owner has created the 4 Auth users in the Supabase
-- Dashboard (Authentication → Users, "Auto Confirm User"), with synthetic
-- emails <username>@<owner-chosen-domain> (decision A2). Passwords are set
-- only in the Dashboard — never write passwords into this file.
-- Replace <username> / <display_name> per member, keep is_owner=true ONLY
-- for Sajjad, then paste into the SQL Editor of the confirmed project.
-- ============================================================================

begin;

insert into public.profiles (id, username, display_name, is_owner, theme_preference)
select u.id, '<username-ali>', 'Ali', false, 'system'
  from auth.users u where u.email = '<username-ali>@<owner-chosen-domain>'
on conflict (id) do nothing;

insert into public.profiles (id, username, display_name, is_owner, theme_preference)
select u.id, '<username-helia>', 'Helia', false, 'system'
  from auth.users u where u.email = '<username-helia>@<owner-chosen-domain>'
on conflict (id) do nothing;

insert into public.profiles (id, username, display_name, is_owner, theme_preference)
select u.id, '<username-sajjad>', 'Sajjad', true, 'system'
  from auth.users u where u.email = '<username-sajjad>@<owner-chosen-domain>'
on conflict (id) do nothing;

insert into public.profiles (id, username, display_name, is_owner, theme_preference)
select u.id, '<username-tahura>', 'Tahura', false, 'system'
  from auth.users u where u.email = '<username-tahura>@<owner-chosen-domain>'
on conflict (id) do nothing;

commit;

-- Verify exactly 4 rows and exactly one owner before continuing:
-- select username, display_name, is_owner from public.profiles order by display_name;
