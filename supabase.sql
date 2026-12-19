-- Paste this whole file into Supabase > SQL Editor > New query, then press Run.
-- It makes one table that holds each person's time for each day.

create table if not exists public.scores (
  id          bigint generated always as identity primary key,
  puzzle_date date        not null,
  player      text        not null check (player in ('Curry', 'Colleen')),
  seconds_ms  integer     not null check (seconds_ms > 0 and seconds_ms < 86400000),
  created_at  timestamptz not null default now(),
  unique (puzzle_date, player)
);

alter table public.scores enable row level security;

-- The app may read all times and add a time. It can never change or delete one.
drop policy if exists "read times" on public.scores;
create policy "read times" on public.scores for select to anon using (true);

drop policy if exists "add a time" on public.scores;
create policy "add a time" on public.scores for insert to anon with check (true);

grant select, insert on public.scores to anon;
