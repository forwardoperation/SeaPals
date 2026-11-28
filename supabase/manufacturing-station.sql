-- Apply after manufacturing-receiving.sql for the technician print station.
begin;

create table if not exists public.manufacturing_printer_status (
  id boolean primary key default true check (id),
  printers jsonb not null check (jsonb_typeof(printers) = 'array'),
  observed_at timestamptz not null default now()
);
alter table public.manufacturing_printer_status enable row level security;
revoke all on public.manufacturing_printer_status from public, anon, authenticated, service_role;
grant select, insert, update on public.manufacturing_printer_status to service_role;

-- A delayed heartbeat must not replace a more recent reading.
create or replace function public.manufacturing_keep_newer_printer_status() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
  if new.observed_at < old.observed_at then return null; end if;
  return new;
end $$;
revoke all on function public.manufacturing_keep_newer_printer_status() from public, anon, authenticated;
drop trigger if exists manufacturing_keep_newer_printer_status on public.manufacturing_printer_status;
create trigger manufacturing_keep_newer_printer_status before update on public.manufacturing_printer_status
  for each row execute function public.manufacturing_keep_newer_printer_status();

-- Classify saved print targets only. Older card sheets omit kind, flyers have
-- no back, and stock builds may still have historical work-ticket statuses.
-- The lease expiry is checked at read time, outside this immutable index key.
create or replace function public.manufacturing_print_alert_candidate(p_phase text,p_kind text,p_state jsonb)
returns text language sql immutable parallel safe set search_path = pg_catalog as $$
  select case
    when p_phase = 'blocked' or p_state->>'hold' = 'true' then 'blocked'
    when (p_kind <> 'stock' and p_state#>>'{ticket,ticket}' = 'needs_review') or
      (p_state->'sheets') @? '$.* ? (@.fronts == "needs_review" || ((!exists(@.kind) || @.kind != "flyer") && @.backs == "needs_review"))'
      then 'review'
    when (p_kind <> 'stock' and p_state#>>'{ticket,ticket}' = 'submitting') or
      (p_state->'sheets') @? '$.* ? (@.fronts == "submitting" || ((!exists(@.kind) || @.kind != "flyer") && @.backs == "submitting"))'
      then 'interrupted'
    else null
  end
$$;
revoke all on function public.manufacturing_print_alert_candidate(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.manufacturing_print_alert_candidate(text,text,jsonb) to service_role;

create index if not exists manufacturing_station_alert_candidates
  on public.manufacturing_orders (updated_at, order_id)
  where inventory_posted_at is null and inventory_released_at is null
    and public.manufacturing_print_alert_candidate(phase,job_kind,state) is not null;

-- JSON aggregation returns every outstanding alert independently of the REST
-- row limit or current queue page. No manifests, event histories, or leases
-- travel to the browser on a station refresh.
create or replace function public.manufacturing_print_alerts() returns jsonb
language sql stable security definer set search_path = pg_catalog, public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'order_id',a.order_id,'display_number',a.display_number,'phase',a.phase,'issue',a.issue,'kind',a.kind
  ) order by a.updated_at,a.order_id), '[]'::jsonb)
  from (
    select m.order_id,m.display_number,m.phase,left(m.issue,500) as issue,m.updated_at,m.leased_until,
      public.manufacturing_print_alert_candidate(m.phase,m.job_kind,m.state) as kind
    from public.manufacturing_orders m
    where m.inventory_posted_at is null and m.inventory_released_at is null
      and public.manufacturing_print_alert_candidate(m.phase,m.job_kind,m.state) is not null
  ) a
  where a.kind <> 'interrupted' or a.leased_until is null or a.leased_until <= now()
$$;
revoke all on function public.manufacturing_print_alerts() from public, anon, authenticated;
grant execute on function public.manufacturing_print_alerts() to service_role;
commit;
