-- Recognition: Supabase schema
-- Run this once in the Supabase SQL editor.
--
-- Design note: this is a mirror, not the source of truth. The backend writes
-- every run to local JSON first and pushes here afterwards. If Supabase is
-- unreachable the product keeps working, which is the only acceptable
-- behaviour for something we have to demo live.

create extension if not exists "pgcrypto";

-- One row per pipeline run.
create table if not exists public.runs (
  run_id        text primary key,
  user_id       uuid references auth.users (id) on delete cascade,
  request       text        not null,
  state         text        not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  -- The target, pulled out so the history list can be rendered without
  -- parsing the whole payload.
  target_name   text,
  target_uniprot text,
  modality      text,

  -- Headline numbers, same reason.
  best_design_id      text,
  best_target_iptm    double precision,
  best_margin         double precision,
  candidate_count     integer,

  -- Honesty flags, carried into the database rather than inferred later.
  used_fixtures       boolean not null default true,
  fixture_source      text,
  identifiers_checked integer,
  identifiers_verified integer,

  payload       jsonb       not null
);

create index if not exists runs_user_created_idx
  on public.runs (user_id, created_at desc);
create index if not exists runs_target_idx
  on public.runs (target_uniprot);

alter table public.runs enable row level security;

-- A signed-in person sees and writes only their own runs.
create policy "own runs are readable"
  on public.runs for select
  using (auth.uid() = user_id);

create policy "own runs are writable"
  on public.runs for insert
  with check (auth.uid() = user_id);

create policy "own runs are updatable"
  on public.runs for update
  using (auth.uid() = user_id);

create policy "own runs are deletable"
  on public.runs for delete
  using (auth.uid() = user_id);

-- Anonymous runs (user_id is null) are readable by anyone with the anon key.
-- That is deliberate: the demo must work without anyone logging in, and no
-- personal data goes in this table.
create policy "anonymous runs are readable"
  on public.runs for select
  using (user_id is null);

create policy "anonymous runs are writable"
  on public.runs for insert
  with check (user_id is null);

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists runs_touch on public.runs;
create trigger runs_touch before update on public.runs
  for each row execute function public.touch_updated_at();
