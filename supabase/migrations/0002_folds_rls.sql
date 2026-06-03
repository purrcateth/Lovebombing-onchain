-- Fix: the Folded Letter tables (folds, fold_panels) were created in 0001 with
-- bare `create table` and no access policies. The app talks to Supabase with the
-- public anon key, so under default RLS it could READ (empty results) but every
-- INSERT was denied — surfacing as "Saved on-chain, but the read model rejected it".
--
-- This grants the anon/authenticated roles full access to the fold tables,
-- matching how the rest of the app uses the bombs table. Idempotent — safe to
-- re-run. Apply in the Supabase SQL editor.

-- 1) Table privileges for the PostgREST roles the app uses.
grant select, insert, update, delete on public.folds        to anon, authenticated;
grant select, insert, update, delete on public.fold_panels  to anon, authenticated;

-- 2) Enable RLS and add permissive "public access" policies (this app has no
--    per-user auth — the anon key is the only client).
alter table public.folds       enable row level security;
alter table public.fold_panels enable row level security;

drop policy if exists "folds public access" on public.folds;
create policy "folds public access" on public.folds
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "fold_panels public access" on public.fold_panels;
create policy "fold_panels public access" on public.fold_panels
  for all to anon, authenticated using (true) with check (true);
