# Copper Cathode Project Tracker

Internal web app for tracking the 233 executable tasks of the copper
cathode economic project (WBS tree, dashboard, task lifecycle with
independent review). Four named members sign in with a username and
password; there is no public sign-up.

## Stack

- Vite + React 19 + TypeScript, HashRouter (stateless deep links)
- Supabase (Postgres + Auth + RPCs) — the browser uses only the
  publishable key; all writes go through SECURITY DEFINER RPCs and
  Row Level Security is the authorization boundary.

## Develop

```bash
npm ci
cp .env.example .env.local   # fill VITE_* values (publishable key only)
npm run dev                  # local fixture preview with empty values
npm test                     # Vitest suite
npm run build                # production build (fails without env)
```

Production builds require `VITE_SUPABASE_URL`,
`VITE_SUPABASE_PUBLISHABLE_KEY`, and `VITE_SYNTHETIC_EMAIL_DOMAIN`
(see `.env.example`). Never put a service-role key in the frontend,
this repository, or CI.

## Database

Schema and reference data live in `supabase/`:

1. `migrations/` — tables, RLS policies, and the eight lifecycle RPCs.
2. `seed/` — generated seed SQL (WBS nodes, tasks, dependencies,
   suggested assignees) plus the rolled-back runtime test suite in
   `tests/` (run only against a disposable project).

The seed SQL in this repository is pre-generated; the offline
generators that produced it depend on private source documents that
are intentionally not published here.

## Deploy

Pushing to `master` runs `.github/workflows/pages.yml`, which builds
with the repository variables `VITE_SUPABASE_URL`,
`VITE_SUPABASE_PUBLISHABLE_KEY`, and `VITE_SYNTHETIC_EMAIL_DOMAIN`
(publishable key only) and deploys `dist/` to GitHub Pages.
