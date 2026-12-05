-- Device-originated casual progress, isolated by the approved account.
begin;
create table if not exists public.player_game_progress (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null check (revision > 0),
  progress jsonb not null check (jsonb_typeof(progress) = 'object'),
  updated_at timestamptz not null default now()
);
alter table public.player_game_progress enable row level security;
revoke all on public.player_game_progress from public, anon, authenticated;
grant select, insert, update on public.player_game_progress to service_role;
commit;
