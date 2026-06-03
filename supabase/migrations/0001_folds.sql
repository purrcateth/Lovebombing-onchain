-- The Folded Letter — read model for the on-chain exquisite corpse.
--
-- The Soroban contract is the source of truth for fold STATE (who sealed what,
-- the commitments, the time-lock). These tables mirror that state for fast UI
-- reads and hold the public IMAGES the chain can't: the connector seams
-- (published at commit) and the revealed panel bodies (uploaded at reveal).
--
-- Apply this in the Supabase SQL editor (this project applies migrations by hand).

create table if not exists public.folds (
  bomb_id     uuid primary key references public.bombs(id) on delete cascade,
  panel_count int  not null default 3,
  reveal_at   bigint not null default 0,   -- unix seconds; 0 = unfold once sealed shut
  created_at  timestamptz not null default now()
);

create table if not exists public.fold_panels (
  id                 uuid primary key default gen_random_uuid(),
  bomb_id            uuid not null references public.folds(bomb_id) on delete cascade,
  idx                int  not null,          -- panel index (0 = head, 1 = torso, ...)
  role               text not null,          -- 'head' | 'torso' | 'legs'
  status             text not null default 'empty',  -- 'empty' | 'sealed' | 'revealed'
  contributor_name   text,
  contributor_wallet text,
  seam_data_url      text,                   -- public ink-bleed seam (set at commit)
  revealed_image_url text,                   -- public panel body (set at reveal)
  committed_at       timestamptz,
  revealed_at        timestamptz,
  unique (bomb_id, idx)
);

create index if not exists fold_panels_bomb_idx on public.fold_panels (bomb_id, idx);
