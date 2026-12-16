-- Apply after players-ranked.sql. The public API supplies the starter catalogue,
-- never a user-provided filter. Each eligible result comes from one game row.
begin;

create or replace function public.multiplayer_match_stats(p_starter_ids text[])
returns jsonb language sql stable security invoker set search_path = pg_catalog, pg_temp as $$
with games as (
  select id, host_id, guest_id, winner, decks,
    case
      when timed_out or game->>'endReason' = 'timeout' then 'timeout'
      -- Older games persisted only the final server-generated concession line.
      when game->>'endReason' = 'concede'
        or (game->>'endReason' is null and game->'log'->>-1 in ('Player 1 conceded.', 'Player 2 conceded.'))
        then 'concede'
      else 'normal'
    end as reason,
    case when game->>'round' ~ '^[0-9]{1,7}$' then (game->>'round')::integer end as rounds,
    case when game->>'first' in ('0','1') then (game->>'first')::integer end as first_seat
  from public.player_matches
  where status = 'finished' and kind = 'ranked' and winner in (0,1)
    and game->>'phase' = 'Finished'
), seats as (
  select g.id, g.winner, g.reason, seat, pilot,
    case when reason <> 'timeout' then g.rounds end as rounds,
    case when reason <> 'timeout' then g.first_seat end as first_seat,
    case when decks->seat->>'id' = any(p_starter_ids)
      then decks->seat->>'id' else 'custom' end as deck_id
  from games g cross join lateral (values (0,host_id),(1,guest_id)) as side(seat,pilot)
), totals as (
  -- Count each game on seat zero, while counting participants from both seats.
  select count(*) filter (where seat = 0) as games,
    count(distinct pilot) as participants,
    count(*) filter (where seat = 0 and reason = 'normal') as normal_wins,
    count(*) filter (where seat = 0 and reason = 'concede') as concessions,
    count(*) filter (where seat = 0 and reason = 'timeout') as timeouts,
    count(rounds) filter (where seat = 0) as round_games,
    count(distinct pilot) filter (where rounds is not null) as round_players,
    round(avg(rounds) filter (where seat = 0), 1) as average_rounds,
    count(first_seat) filter (where seat = 0) as first_games,
    count(distinct pilot) filter (where first_seat is not null) as first_players,
    count(*) filter (where seat = 0 and winner = first_seat) as first_wins
  from seats
), summary as (
  select jsonb_build_object('games',games, 'normalWins',normal_wins, 'concessions',concessions, 'timeouts',timeouts,
      -- Failed starts stay out of completed games and never unlock this report.
      'unansweredStarts', (
        select count(*) from public.player_matches
        where kind = 'ranked' and status = 'closed' and timed_out and not (host_acted and guest_acted)
      ))
    || case when round_games >= 5 and round_players >= 3 then
      jsonb_build_object('roundGames',round_games, 'averageRounds',average_rounds) else '{}'::jsonb end
    || case when first_games >= 5 and first_players >= 3 then
      jsonb_build_object('firstGames',first_games, 'firstWins',first_wins) else '{}'::jsonb end
    as report
  from totals where games >= 5 and participants >= 3
), deck_totals as (
  -- A mirror is one game and two appearances. Require three pilots of this
  -- particular deck, even if a single player has faced many different rivals.
  select deck_id, count(distinct id) as games, count(*) as appearances,
    count(*) filter (where seat = winner) as wins
  from seats where reason <> 'timeout'
  group by deck_id
  having count(distinct id) >= 5 and count(distinct pilot) >= 3
), pairs as (
  -- One ordered pair per match, independent of who hosted or moved first.
  -- Each side must be played by three distinct people in this matchup.
  select a.deck_id, b.deck_id as opponent, count(*) as games,
    count(*) filter (where a.seat = a.winner) as wins
  from seats a join seats b on b.id = a.id and a.deck_id < b.deck_id
  where a.reason <> 'timeout'
  group by a.deck_id,b.deck_id
  having count(*) >= 5 and count(distinct a.pilot) >= 3 and count(distinct b.pilot) >= 3
)
select jsonb_build_object(
  'scope','ranked',
  'overall', (select report from summary),
  'matchups', coalesce((select jsonb_agg(jsonb_build_object('deckId',deck_id, 'opponentDeckId',opponent,
    'games',games, 'wins',wins) order by games desc, deck_id, opponent)
    from pairs), '[]'::jsonb),
  'decks', coalesce((select jsonb_agg(jsonb_build_object('id',deck_id, 'games',games,
    'appearances',appearances, 'wins',wins) order by appearances desc, deck_id)
    from deck_totals), '[]'::jsonb)
);
$$;

revoke all on function public.multiplayer_match_stats(text[]) from public, anon, authenticated;
grant execute on function public.multiplayer_match_stats(text[]) to service_role;
commit;
