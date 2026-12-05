-- Install after players-social.sql. Hidden draws and deck lists are server-only.
begin;

create table if not exists public.player_matches (
  id uuid primary key default gen_random_uuid(),
  friendship_id uuid references public.player_friendships(id) on delete set null,
  host_id uuid not null references public.player_profiles(user_id) on delete cascade,
  guest_id uuid not null references public.player_profiles(user_id) on delete cascade,
  host_name text not null,
  guest_name text not null,
  status text not null default 'invited' check (status in ('invited','selecting','playing','finished','closed')),
  revision integer not null default 0 check (revision >= 0),
  decks jsonb not null default '[null,null]'::jsonb,
  game jsonb,
  winner smallint check (winner in (0,1)),
  updated_at timestamptz not null default now(),
  check (host_id <> guest_id)
);
create unique index if not exists player_matches_active_pair on public.player_matches
  (least(host_id,guest_id), greatest(host_id,guest_id)) where status in ('invited','selecting','playing');
create index if not exists player_matches_host on public.player_matches (host_id,updated_at desc);
create index if not exists player_matches_guest on public.player_matches (guest_id,updated_at desc);
alter table public.player_matches enable row level security;
revoke all on public.player_matches from public,anon,authenticated;
grant select,insert,update on public.player_matches to service_role;

create or replace function public.invite_player_match(p_actor uuid,p_friendship uuid)
returns uuid language plpgsql security invoker set search_path = pg_catalog,pg_temp as $$
declare
  peer uuid;
  match_id uuid;
begin
  select case when sender_id = p_actor then recipient_id else sender_id end into peer
    from public.player_friendships
    where id = p_friendship and accepted and p_actor in (sender_id,recipient_id) for share;
  if peer is null then raise exception using errcode = 'P0001', message = 'friend_required'; end if;
  insert into public.player_matches(friendship_id,host_id,guest_id,host_name,guest_name)
    select p_friendship,p_actor,peer,h.display_name,g.display_name
    from public.player_profiles h, public.player_profiles g where h.user_id=p_actor and g.user_id=peer
    on conflict do nothing returning id into match_id;
  if match_id is null then
    select id into match_id from public.player_matches
      where least(host_id,guest_id)=least(peer,p_actor) and greatest(host_id,guest_id)=greatest(peer,p_actor)
        and status in ('invited','selecting','playing');
  end if;
  return match_id;
end; $$;
revoke all on function public.invite_player_match(uuid,uuid) from public,anon,authenticated;
grant execute on function public.invite_player_match(uuid,uuid) to service_role;
commit;
