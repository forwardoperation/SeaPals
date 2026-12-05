-- SeaRealm player identities and consent-based friend requests.
-- Apply in the same Supabase project as the existing verified family accounts.
begin;

create table if not exists public.player_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (
    display_name = btrim(display_name) and char_length(display_name) between 1 and 32
    and display_name !~ '[[:cntrl:]]'
  ),
  friend_code text not null unique default upper(left(replace(gen_random_uuid()::text, '-', ''), 12))
    check (friend_code ~ '^[0-9A-F]{12}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.player_friendships (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.player_profiles(user_id) on delete cascade,
  recipient_id uuid not null references public.player_profiles(user_id) on delete cascade,
  accepted boolean not null default false,
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);
create unique index if not exists player_friendships_pair on public.player_friendships (
  least(sender_id, recipient_id), greatest(sender_id, recipient_id)
);
create index if not exists player_friendships_outgoing on public.player_friendships (sender_id);
create index if not exists player_friendships_incoming on public.player_friendships (recipient_id);

-- The API verifies the signed-in family account before accessing these tables.
-- Account IDs and a searchable player directory are never exposed to the app.
alter table public.player_profiles enable row level security;
alter table public.player_friendships enable row level security;
revoke all on public.player_profiles, public.player_friendships from public, anon, authenticated;
grant select, insert, update, delete on public.player_profiles, public.player_friendships to service_role;

create or replace function public.player_friends(p_actor uuid, p_action text, p_target text default null)
returns jsonb
language plpgsql security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  peer uuid;
  relationship uuid;
  result jsonb;
begin
  if not exists (select 1 from public.player_profiles where user_id = p_actor) then
    raise exception using errcode = 'P0001', message = 'profile_required';
  end if;
  if p_action = 'request' then
    select user_id into peer from public.player_profiles where friend_code = p_target;
    if peer is null then
      raise exception using errcode = 'P0001', message = 'unknown_code';
    elsif peer = p_actor then
      raise exception using errcode = 'P0001', message = 'own_code';
    end if;
    insert into public.player_friendships (sender_id, recipient_id) values (p_actor, peer)
      on conflict do nothing;
  elsif p_action in ('accept', 'decline', 'cancel', 'remove') then
    relationship := p_target::uuid;
    if p_action = 'accept' then
      update public.player_friendships set accepted = true
        where id = relationship and recipient_id = p_actor;
    elsif p_action = 'decline' then
      delete from public.player_friendships
        where id = relationship and recipient_id = p_actor and not accepted;
    elsif p_action = 'cancel' then
      delete from public.player_friendships
        where id = relationship and sender_id = p_actor and not accepted;
    else
      delete from public.player_friendships
        where id = relationship and (sender_id = p_actor or recipient_id = p_actor) and accepted;
    end if;
  elsif p_action is distinct from 'list' then
    raise exception using errcode = '22023', message = 'invalid_action';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', f.id,
    'name', p.display_name,
    'status', case when f.accepted then 'friend' when f.recipient_id = p_actor then 'received' else 'sent' end
  ) order by lower(p.display_name), f.id), '[]'::jsonb) into result
  from public.player_friendships f
  join public.player_profiles p on p.user_id = case when f.sender_id = p_actor then f.recipient_id else f.sender_id end
  where f.sender_id = p_actor or f.recipient_id = p_actor;
  return result;
end;
$$;
revoke all on function public.player_friends(uuid, text, text) from public, anon, authenticated;
grant execute on function public.player_friends(uuid, text, text) to service_role;
commit;
