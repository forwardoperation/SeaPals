-- Install after players-ranked.sql. A permanent slot avoids deriving a public
-- alias from the account UUID, a display name, or a player's changing position.
begin;

alter table public.player_rankings
  add column if not exists alias_slot bigint generated always as identity;
create unique index if not exists player_rankings_alias_slot on public.player_rankings(alias_slot);

create or replace function public.player_rankings_report(p_actor uuid,p_starter_ids text[])
returns jsonb language plpgsql security invoker set search_path = pg_catalog,pg_temp as $$
declare
  result jsonb;
begin
  -- Settle this player's overdue games before taking the report snapshot.
  -- Reading the leaderboard never creates, claims or renews a search ticket.
  perform public.expire_ranked_match(p_actor,null);

  with vocabulary as (
    -- Keep the order stable. A permutation of the 32 x 32 combinations avoids
    -- repeating the same animal for the first 32 people. Later sets get a suffix.
    select array['Sunny','Silver','Golden','Breezy','Moonlit','Gentle','Playful','Dancing',
      'Bright','Curious','Quiet','Bold','Swift','Daring','Calm','Merry',
      'Sandy','Misty','Indigo','Azure','Opal','Jade','Pearl','Coral',
      'Lucky','Starry','Velvet','Brave','Gliding','Happy','Sparkling','Spotted'] as adjectives,
      array['Dolphin','Sea Lion','Ray','Turtle','Otter','Starfish','Clownfish','Seahorse',
      'Orca','Whale','Octopus','Manta','Seal','Sea Dragon','Jellyfish','Nautilus',
      'Pufferfish','Goby','Sunfish','Blue Tang','Narwhal','Lobster','Crab','Marlin',
      'Lionfish','Squid','Swordfish','Stingray','Manatee','Sea Slug','Angelfish','Mola'] as species
  ), rated as (
    select user_id = p_actor as self, rating, wins, losses,
      rank() over (order by rating desc) as place,
      (((alias_slot - 1) % 1024) * 313) % 1024 as slot,
      (alias_slot - 1) / 1024 as cycle
    from public.player_rankings where wins + losses > 0
  ), standings as (
    select self,rating,wins,losses,place,
      adjectives[1 + slot % 32] || ' ' || species[1 + slot / 32]
        || case when cycle > 0 then ' ' || (cycle + 1)::text else '' end as alias
    from rated cross join vocabulary
  ), played as (
    select id,updated_at,
      case when (host_id = p_actor) = (winner = 0) then 'W' else 'L' end as outcome,
      case
        when timed_out or game->>'endReason' = 'timeout' then 'timeout'
        when game->>'endReason' = 'concede' or (game->>'endReason' is null
          and game->'log'->>-1 in ('Player 1 conceded.', 'Player 2 conceded.')) then 'concede'
        else 'normal'
      end as reason,
      decks->(case when host_id = p_actor then 0 else 1 end)->>'id' as deck_id
    from public.player_matches
    where kind = 'ranked' and status = 'finished' and winner in (0,1)
      and rating_delta is not null and p_actor in (host_id,guest_id)
  ), ordered as (
    select outcome, row_number() over newest as n,
      row_number() over newest - row_number() over (partition by outcome order by updated_at desc,id desc) as run
    from played window newest as (order by updated_at desc,id desc)
  ), streaks as (
    select outcome, min(n) as first_game, count(*) as games from ordered group by outcome,run
  ), reasons as (
    select reason, count(*) filter (where outcome = 'W') as wins, count(*) filter (where outcome = 'L') as losses
    from (values ('normal'),('concede'),('timeout')) as categories(reason)
      left join played using(reason)
    group by reason
  ), decks as (
    -- Count only the actor's deck. Identifiers outside the server catalogue
    -- may contain private text. Never include them or user-authored labels.
    select case when deck_id = any(p_starter_ids) then deck_id else 'custom' end as starter,
      count(*) filter (where outcome = 'W') as wins, count(*) filter (where outcome = 'L') as losses
    from played where reason <> 'timeout' group by 1
  )
  select jsonb_build_object(
    'leaderboard', coalesce((select jsonb_agg(to_jsonb(s) order by place,alias) from standings s),'[]'::jsonb),
    'player', coalesce((select to_jsonb(s) - 'self' from standings s where self),
      jsonb_build_object('alias',null,'place',null,'rating',1000,'wins',0,'losses',0))
      || jsonb_build_object(
        'recent',coalesce((select jsonb_agg(outcome order by n) from ordered where n <= 10),'[]'::jsonb),
        'currentStreak',coalesce((select jsonb_build_object('result',outcome,'count',games)
          from streaks where first_game = 1),jsonb_build_object('result',null,'count',0)),
        'bestWinStreak',coalesce((select max(games) from streaks where outcome = 'W'),0),
        'outcomes',(select jsonb_object_agg(reason,jsonb_build_object('wins',wins,'losses',losses)) from reasons),
        'decks',coalesce((select jsonb_agg(jsonb_build_object('id',starter,'wins',wins,'losses',losses)
          order by wins + losses desc,starter) from decks),'[]'::jsonb)
      )
  ) into result;
  return result;
end; $$;
revoke all on function public.player_rankings_report(uuid,text[]) from public,anon,authenticated;
grant execute on function public.player_rankings_report(uuid,text[]) to service_role;
commit;
