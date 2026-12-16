-- Apply after players-social.sql and players-matches.sql, before deploying the API.
-- Only the service-role API can snapshot a deck, pair players or persist a result.
begin;

alter table public.player_matches
  add column if not exists kind text not null default 'friend' check (kind in ('friend', 'ranked')),
  add column if not exists active_seat smallint check (active_seat in (0, 1)),
  add column if not exists host_acted boolean not null default false,
  add column if not exists guest_acted boolean not null default false,
  add column if not exists deadline timestamptz,
  add column if not exists timed_out boolean not null default false,
  add column if not exists rating_delta smallint;

-- One active game per pair per mode. A private challenge must neither
-- disclose a blind pairing nor be blocked by it, in either direction.
create unique index if not exists player_matches_active_pair_by_kind on public.player_matches
  (kind, least(host_id,guest_id), greatest(host_id,guest_id)) where status in ('invited','selecting','playing');
drop index if exists public.player_matches_active_pair;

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
  insert into public.player_matches(kind,friendship_id,host_id,guest_id,host_name,guest_name)
    select 'friend',p_friendship,p_actor,peer,h.display_name,g.display_name
    from public.player_profiles h, public.player_profiles g where h.user_id=p_actor and g.user_id=peer
    on conflict do nothing returning id into match_id;
  if match_id is null then
    select id into match_id from public.player_matches
      where kind = 'friend' and least(host_id,guest_id)=least(peer,p_actor)
        and greatest(host_id,guest_id)=greatest(peer,p_actor) and status in ('invited','selecting','playing');
  end if;
  return match_id;
end; $$;

create table if not exists public.player_rankings (
  user_id uuid primary key references public.player_profiles(user_id) on delete cascade,
  rating integer not null default 1000,
  wins integer not null default 0 check (wins >= 0),
  losses integer not null default 0 check (losses >= 0)
);
create index if not exists player_rankings_standings on public.player_rankings(rating desc)
  where wins + losses > 0;

-- Keep the request ID for seven days so a retry of the same tap cannot start
-- another game. A consumed or cancelled ticket retains no private deck data.
create table if not exists public.player_ranked_tickets (
  user_id uuid not null references public.player_rankings(user_id) on delete cascade,
  ticket_id uuid not null,
  queued_at timestamptz not null,
  expires_at timestamptz not null,
  deck jsonb,
  match_id uuid references public.player_matches(id) on delete set null,
  primary key (user_id,ticket_id),
  check (match_id is null or deck is null)
);
create unique index if not exists player_ranked_one_search on public.player_ranked_tickets(user_id) where deck is not null;
create index if not exists player_ranked_expiration on public.player_ranked_tickets(expires_at);
alter table public.player_rankings enable row level security;
alter table public.player_ranked_tickets enable row level security;
revoke all on public.player_rankings,public.player_ranked_tickets from public,anon,authenticated;
grant select,insert,update on public.player_rankings,public.player_ranked_tickets to service_role;
grant delete on public.player_ranked_tickets to service_role;

-- The revision check on the board makes the final move, concession and timeout
-- mutually exclusive. Ratings are committed as part of the same transaction.
create or replace function public.ranked_match_transition()
returns trigger language plpgsql security invoker set search_path = pg_catalog,pg_temp as $$
declare
  host_rating integer;
  guest_rating integer;
  winning_player uuid;
  affected integer;
begin
  if tg_op = 'INSERT' then
    -- Both decks are committed. If dealing needs a retry, the clock still starts here.
    new.deadline := clock_timestamp() + interval '48 hours';
    return new;
  end if;
  if old.status not in ('selecting','playing') then return null; end if;
  if old.deadline <= clock_timestamp() and not new.timed_out then return null; end if;
  if new.status = 'playing' then
    if new.active_seat is null then raise exception 'active_seat_required'; end if;
    -- Both players build against the same deadline from pairing. The last
    -- setup confirmation starts a full first turn even if the seat is unchanged.
    if old.status = 'playing' and new.game->>'phase' is distinct from 'Setup'
      and (old.game->>'phase' = 'Setup' or new.active_seat is distinct from old.active_seat) then
      new.deadline := clock_timestamp() + interval '48 hours';
    end if;
  elsif new.status in ('closed','finished') then
    new.deadline := null;
    new.active_seat := null;
    if new.status = 'closed' then
      if not new.timed_out or (new.host_acted and new.guest_acted
        and (old.game->>'phase' is distinct from 'Setup' or old.game->'setupDone' is distinct from '[false,false]'::jsonb))
      then raise exception 'invalid_ranked_close'; end if;
      return new;
    end if;
    if old.status <> 'playing' or new.winner is null then raise exception 'winner_required'; end if;
    winning_player := case when new.winner = 0 then new.host_id else new.guest_id end;
    -- A player can finish several games at once. Serialize the short Elo update
    -- so every result uses the ratings committed by the preceding result.
    perform pg_advisory_xact_lock(72831,1);
    select rating into host_rating from public.player_rankings where user_id = new.host_id;
    select rating into guest_rating from public.player_rankings where user_id = new.guest_id;
    new.rating_delta := round(32 * (case when new.winner = 0 then 1 else 0 end
      - 1 / (1 + power(10::numeric,(guest_rating - host_rating) / 400.0))));
    update public.player_rankings set
      rating = rating + new.rating_delta * (case when user_id = new.host_id then 1 else -1 end),
      wins = wins + case when user_id = winning_player then 1 else 0 end,
      losses = losses + case when user_id <> winning_player then 1 else 0 end
      where user_id in (new.host_id,new.guest_id);
    get diagnostics affected = row_count;
    if affected <> 2 then raise exception 'missing_ranked_participant'; end if;
  end if;
  return new;
end; $$;
revoke all on function public.ranked_match_transition() from public,anon,authenticated;
grant execute on function public.ranked_match_transition() to service_role;
drop trigger if exists ranked_match_transition on public.player_matches;
create trigger ranked_match_transition before insert or update of status,game,decks,revision,active_seat
  on public.player_matches for each row when (new.kind = 'ranked')
  execute function public.ranked_match_transition();

-- A shared setup deadline with two unfinished reefs has no single player
-- at fault. After one player finishes, active_seat identifies the other.
-- Older sequential games have no setupDone array and keep their usual clock.
create or replace function public.expire_ranked_match(p_actor uuid,p_id uuid)
returns void language plpgsql security invoker set search_path = pg_catalog,pg_temp as $$
begin
  with due as (
    select id,host_acted and guest_acted
      and (game->>'phase' is distinct from 'Setup' or game->'setupDone' is distinct from '[false,false]'::jsonb)
      as rated from public.player_matches
      where (p_id is null or id = p_id) and kind = 'ranked' and p_actor in (host_id,guest_id)
        and status in ('selecting','playing') and deadline <= clock_timestamp()
      order by deadline,id for update skip locked
  )
  update public.player_matches m set
    status = case when due.rated then 'finished' else 'closed' end,
    winner = case when due.rated then 1 - active_seat end,
    game = case when due.rated then game || jsonb_build_object(
      'phase','Finished','winner',1 - active_seat,'endReason','timeout',
      'log', (game->'log') || jsonb_build_array(format('Player %s ran out of time.',active_seat+1))) end,
    timed_out = true, revision = revision + 1, updated_at = clock_timestamp()
    from due where m.id = due.id;
end; $$;
revoke all on function public.expire_ranked_match(uuid,uuid) from public,anon,authenticated;
grant execute on function public.expire_ranked_match(uuid,uuid) to service_role;

-- A fresh ticket UUID identifies one intentional search. Retry the same UUID
-- after an ambiguous network failure. Status never creates or renews a ticket.
create or replace function public.player_ranked(p_actor uuid,p_action text,p_deck jsonb default null,p_ticket uuid default null)
returns jsonb language plpgsql security invoker set search_path = pg_catalog,pg_temp as $$
declare
  me public.player_rankings%rowtype;
  mine public.player_ranked_tickets%rowtype;
  peer public.player_ranked_tickets%rowtype;
  game_id uuid;
  host_first boolean;
  aliases text[];
  at_time timestamptz;
  standing bigint;
  replay boolean := false;
begin
  if p_action not in ('status','queue','cancelQueue') then raise exception 'unknown_ranked_action'; end if;
  perform public.expire_ranked_match(p_actor,null);
  if p_action <> 'status' or exists (
    select 1 from public.player_ranked_tickets where user_id = p_actor and deck is not null
  ) then
    -- Serialize the beta's short queue transactions. Two simultaneous joins see
    -- one another even when neither user returns to poll. No lock spans a deal.
    perform pg_advisory_xact_lock(72831,1);
    at_time := clock_timestamp();
    delete from public.player_ranked_tickets where expires_at <= at_time;

    if p_action = 'cancelQueue' then
      update public.player_ranked_tickets set deck = null
        where user_id = p_actor and deck is not null and (p_ticket is null or ticket_id = p_ticket);
    elsif p_action = 'queue' then
      if not exists (select 1 from public.player_profiles where user_id = p_actor) then
        raise exception 'profile_required';
      end if;
      select match_id into game_id from public.player_ranked_tickets
        where user_id = p_actor and ticket_id = p_ticket;
      replay := found;
      if not replay then
        if p_deck is null or jsonb_typeof(p_deck->'cards') is distinct from 'array' then
          raise exception 'deck_required';
        end if;
        if (select count(*) from public.player_matches where p_actor in (host_id,guest_id)
          and kind = 'ranked' and status in ('selecting','playing')) >= 3 then
          raise exception 'ranked_full';
        end if;
        insert into public.player_rankings(user_id) values (p_actor) on conflict do nothing;
        insert into public.player_ranked_tickets(user_id,ticket_id,deck,queued_at,expires_at)
          values (p_actor,coalesce(p_ticket,gen_random_uuid()),p_deck,at_time,at_time + interval '168 hours')
          on conflict do nothing;
      end if;
    end if;

    select * into mine from public.player_ranked_tickets where user_id = p_actor and deck is not null;
    if found and not replay and p_action <> 'cancelQueue' then
      -- An existing ticket can become eligible when a previous game ends.
      -- There is no rating cutoff in this small pool. Break ties by queue age.
      select t.* into peer from public.player_ranked_tickets t
        join public.player_rankings r on r.user_id = t.user_id
        where t.user_id <> p_actor and t.deck is not null and t.expires_at > at_time
          and not exists (select 1 from public.player_matches m
            where m.kind = 'ranked' and least(m.host_id,m.guest_id) = least(p_actor,t.user_id)
              and greatest(m.host_id,m.guest_id) = greatest(p_actor,t.user_id)
              and m.status in ('invited','selecting','playing'))
          and (select count(*) from public.player_matches m where t.user_id in (m.host_id,m.guest_id)
            and m.kind = 'ranked' and m.status in ('selecting','playing')) < 3
        order by abs(r.rating - (select rating from public.player_rankings where user_id = p_actor)),
          t.queued_at,t.user_id limit 1;
      if found then
        host_first := random() < 0.5;
        -- Fresh aliases per game. Keep each opponent distinguishable without
        -- exposing permanent player identifiers or anyone's chosen name.
        select array_agg(species.name order by random()) into aliases
          from unnest(array['Blue Tang','Manta Ray','Sea Otter','Flying Fish','Sea Turtle','Coral Grouper',
            'Dolphin','Moon Jelly','Tiger Shark','Humpback Whale','Sea Lion','Giant Clam','Hermit Crab',
            'Clownfish','Moray Eel','Seahorse']) as species(name)
          where not exists (select 1 from public.player_matches m
            where m.kind = 'ranked' and m.status in ('selecting','playing')
              and (m.host_id in (p_actor,peer.user_id) or m.guest_id in (p_actor,peer.user_id))
              and species.name in (m.host_name,m.guest_name));
        insert into public.player_matches(kind,status,host_id,guest_id,host_name,guest_name,decks)
          values ('ranked','selecting',case when host_first then p_actor else peer.user_id end,
            case when host_first then peer.user_id else p_actor end,aliases[1],aliases[2],
            case when host_first then jsonb_build_array(mine.deck,peer.deck) else jsonb_build_array(peer.deck,mine.deck) end)
          on conflict do nothing returning id into game_id;
        if game_id is not null then
          update public.player_ranked_tickets set match_id = game_id, deck = null
            where user_id in (p_actor,peer.user_id) and deck is not null;
          mine.deck := null;
        end if;
      end if;
    end if;
  end if;
  select * into me from public.player_rankings where user_id = p_actor;
  if me.wins + me.losses > 0 then
    select 1 + count(*) into standing from public.player_rankings where wins + losses > 0 and rating > me.rating;
  end if;
  return jsonb_build_object('rating',coalesce(me.rating,1000),'wins',coalesce(me.wins,0),
    'losses',coalesce(me.losses,0),'place',standing,'queued',mine.deck is not null,
    'matchId',case when p_action = 'queue' then game_id end,
    'expiresAt',case when mine.deck is not null then mine.expires_at end,'queuedDeck',mine.deck->>'name');
end; $$;
revoke all on function public.player_ranked(uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.player_ranked(uuid,text,jsonb,uuid) to service_role;
commit;
