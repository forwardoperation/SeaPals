-- Apply after store-reef-promos.sql and the workshop migrations. Only new
-- successful payments enqueue order inserts. Staff can also request an independent manual sheet.
begin;

create table if not exists public.store_reef_promo_print_jobs (
  order_id uuid primary key references public.store_orders(id),
  status text not null default 'queued' check (status in ('queued','preparing','submitting','submitted','needs_review')),
  sheet_count integer not null check (sheet_count > 0),
  release_id text references public.manufacturing_releases(id),
  lease_token uuid unique,
  leased_until timestamptz,
  issue text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  offer_version smallint not null default 2
);
-- Existing jobs retain the artwork and terms they were created with. They
-- remain available for auditing and cannot be claimed by the new printer.
alter table public.store_reef_promo_print_jobs add column if not exists offer_version smallint not null default 1;
alter table public.store_reef_promo_print_jobs alter column offer_version set default 2;
-- Customer jobs keep their existing identifier. A manual job belongs to a
-- manual batch, and never has a corresponding order or payment.
alter table public.store_reef_promo_print_jobs add column if not exists manual_batch_id uuid
  references public.store_reef_promo_manual_batches(id);
alter table public.store_reef_promo_print_jobs add column if not exists job_id uuid
  generated always as (coalesce(order_id,manual_batch_id)) stored;
alter table public.store_reef_promo_print_jobs add column if not exists job_kind text
  generated always as (case when order_id is null then 'manual' else 'order' end) stored;
do $$ begin
  if exists(select 1 from pg_constraint where conrelid='public.store_reef_promo_print_jobs'::regclass
      and contype='p' and pg_get_constraintdef(oid)='PRIMARY KEY (order_id)') then
    create unique index if not exists store_reef_promo_print_customer_order on store_reef_promo_print_jobs(order_id);
    alter table store_reef_promo_print_jobs drop constraint store_reef_promo_print_jobs_pkey;
    alter table store_reef_promo_print_jobs alter column order_id drop not null;
    alter table store_reef_promo_print_jobs add primary key(job_id);
  end if;
end $$;
alter table public.store_reef_promo_print_jobs drop constraint if exists store_reef_promo_print_source;
alter table public.store_reef_promo_print_jobs add constraint store_reef_promo_print_source check (
  num_nonnulls(order_id,manual_batch_id)=1 and (manual_batch_id is null or sheet_count=1)
);
create index if not exists store_reef_promo_print_queue on public.store_reef_promo_print_jobs(created_at)
  where status in ('queued','preparing','submitting');
create index if not exists store_reef_promo_print_review on public.store_reef_promo_print_jobs(updated_at,job_id)
  where offer_version=2 and status='needs_review';
alter table public.store_reef_promo_print_jobs enable row level security;
revoke all on public.store_reef_promo_print_jobs from public, anon, authenticated;
grant select on public.store_reef_promo_print_jobs to service_role;

create or replace function public.manual_reef_promo_print_summary(job public.store_reef_promo_print_jobs)
returns jsonb language sql stable set search_path=public,pg_temp as $$
  select jsonb_build_object('job_id',job.job_id,'job_kind',job.job_kind,'request_id',b.request_id,
    'order_number','PROMO-'||upper(left(job.job_id::text,8)), 'status',job.status,'sheet_count',job.sheet_count,
    'issue',job.issue,'updated_at',job.updated_at,'created_at',job.created_at,'valid_from',b.valid_from,'livemode',b.livemode)
    from store_reef_promo_manual_batches b where b.id=job.manual_batch_id;
$$;

create or replace function public.request_manual_reef_promo_print(p_request_id uuid,p_livemode boolean)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare batch_id uuid; collision text; job store_reef_promo_print_jobs;
begin
  if p_request_id is null or p_livemode is null then raise exception 'A sheet request ID and store mode are required'; end if;
  loop
    begin
      insert into store_reef_promo_manual_batches(request_id,livemode) values(p_request_id,p_livemode)
        on conflict(request_id) do nothing returning id into batch_id;
      exit;
    exception when unique_violation then
      get stacked diagnostics collision=constraint_name;
      if collision not in ('store_reef_promo_manual_ref','store_reef_promo_manual_batches_pkey') then raise; end if;
      -- Try a new UUID if the generated ID or its printed prefix already exists.
    end;
  end loop;
  if batch_id is not null then
    perform generate_store_reef_promo_sheet(null,batch_id,1);
    insert into store_reef_promo_print_jobs(manual_batch_id,sheet_count) values(batch_id,1) returning * into job;
  else
    select q.* into strict job from store_reef_promo_manual_batches b
      join store_reef_promo_print_jobs q on q.manual_batch_id=b.id where b.request_id=p_request_id;
  end if;
  return manual_reef_promo_print_summary(job);
end $$;

create or replace function public.list_manual_reef_promo_prints(p_limit integer)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce(jsonb_agg(summary order by created_at desc,job_id desc),'[]'::jsonb) from (
    select manual_reef_promo_print_summary(q) as summary,q.created_at,q.job_id
      from store_reef_promo_print_jobs q where q.manual_batch_id is not null
      order by q.created_at desc,q.job_id desc limit greatest(1,least(coalesce(p_limit,25),100))
  ) recent;
$$;

create or replace function public.enqueue_store_reef_promo_print() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare units integer;
begin
  if tg_op='UPDATE' and old.payment_status='paid' and old.inventory_state='committed' then return new; end if;
  if new.fulfillment_status in ('shipped','ready_for_pickup','picked_up') and new.reef_promo_valid_from is null then
    return new; -- A historical handoff that predates the promotion.
  end if;
  select sum(i.quantity) into units from store_order_items i where i.order_id=new.id and not i.is_promo_reward
    and i.unit_amount_cents>0 and store_reef_promo_pack_count(i.product_id,i.sku)>0;
  if units>0 then
    -- A payment received on hold keeps its place; issuance and printing can
    -- resume after clearance, even if only the fulfillment status changes.
    if store_reef_promo_printable(new) then perform issue_store_promo_codes(new.id); end if;
    insert into store_reef_promo_print_jobs(order_id,sheet_count) values(new.id,units)
      on conflict (order_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists enqueue_store_reef_promo_print on public.store_orders;
create trigger enqueue_store_reef_promo_print after insert or update of payment_status,inventory_state on public.store_orders
  for each row when (new.payment_status='paid' and new.inventory_state='committed') execute function public.enqueue_store_reef_promo_print();

-- A promo print is independent of the card manufacturing job. Its original
-- Epson background and card must remain available for an operator reprint.
create or replace function public.protect_store_reef_promo_print_release() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if to_jsonb(new)->>'archived_at' is not null and exists(
    select 1 from store_reef_promo_print_jobs where release_id=new.id
  ) then raise exception 'A promo sheet pins this artwork release'; end if;
  return new;
end $$;
drop trigger if exists protect_store_reef_promo_print_release on public.manufacturing_releases;
create trigger protect_store_reef_promo_print_release before update on public.manufacturing_releases
  for each row execute function public.protect_store_reef_promo_print_release();

create or replace function public.claim_store_reef_promo_print(p_token uuid,p_allow_test boolean) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare job store_reef_promo_print_jobs; purchase store_orders; active_id text; sheets jsonb; label text;
begin
  if p_token is null then raise exception 'A printer lease is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_token::text,0));
  -- Once a sheet may have reached the spooler only staff can submit it again.
  update store_reef_promo_print_jobs set status='needs_review',issue='Check the Epson output before reprinting.',
    leased_until=null,updated_at=clock_timestamp() where offer_version=2 and status='submitting' and leased_until<=now();
  select * into job from store_reef_promo_print_jobs where lease_token=p_token;
  if found then
    if job.offer_version<>2 or job.status<>'preparing' or job.leased_until<=now() then return null; end if;
  else
    -- A shared settings lock serializes the pin with release activation and archive.
    select r.id into active_id from manufacturing_settings s join manufacturing_releases r on r.id=s.active_release
      where s.id and r.manifest_text::jsonb->>'promoInsertVersion'='reef-dive-promo-v3' for share of s,r;
    select q.* into job from store_reef_promo_print_jobs q
      where q.offer_version=2 and (q.status='queued' or (q.status='preparing' and q.leased_until<=now()))
        and (q.release_id is not null or active_id is not null)
        and (exists(select 1 from store_orders o where o.id=q.order_id
              and (o.payment_livemode or p_allow_test) and store_reef_promo_printable(o) for update skip locked)
          or exists(select 1 from store_reef_promo_manual_batches b where b.id=q.manual_batch_id and (b.livemode or p_allow_test)))
      order by q.created_at,q.job_id limit 1 for update of q skip locked;
    if not found then return null; end if;
    update store_reef_promo_print_jobs set status='preparing',release_id=coalesce(release_id,active_id),
      lease_token=p_token,leased_until=now()+interval '2 minutes',updated_at=clock_timestamp(),issue=null
      where job_id=job.job_id returning * into job;
  end if;
  if job.manual_batch_id is not null then
    if not exists(select 1 from store_reef_promo_manual_batches where id=job.manual_batch_id and (livemode or p_allow_test)) then return null; end if;
    sheets:=read_store_reef_promo_sheets(null,job.manual_batch_id);
    label:='PROMO-'||upper(left(job.job_id::text,8));
  else
    select * into purchase from store_orders where id=job.order_id for update;
    if not store_reef_promo_printable(purchase) or not (purchase.payment_livemode or p_allow_test) then return null; end if;
    sheets:=issue_store_promo_codes(job.order_id);
    label:=purchase.order_number;
  end if;
  return jsonb_build_object('job_id',job.job_id,'job_kind',job.job_kind,'order_id',job.order_id,
    'order_number',label,'lease_token',p_token,'release_id',job.release_id,'sheets',sheets);
end $$;

create or replace function public.update_store_reef_promo_print(p_order uuid,p_token uuid,p_action text,p_issue text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare job store_reef_promo_print_jobs; purchase store_orders;
begin
  select * into purchase from store_orders where id=p_order for share;
  select * into job from store_reef_promo_print_jobs where job_id=p_order for update;
  if not found or job.offer_version<>2 or p_token is null or job.lease_token is distinct from p_token then raise exception 'Invalid promo print lease'; end if;
  if p_action='done' and job.status='submitted' then return true; end if;
  if p_action='block' and job.status='needs_review' then return true; end if;
  if job.status not in ('preparing','submitting') or job.leased_until is null or job.leased_until<=now() then
    raise exception 'Expired promo print lease'; end if;
  if job.order_id is not null and p_action in ('start','heartbeat') and not store_reef_promo_printable(purchase) then raise exception 'Order is no longer eligible for promo printing'; end if;
  if p_action='heartbeat' or (p_action='start' and job.status='submitting') then
    update store_reef_promo_print_jobs set leased_until=now()+interval '2 minutes' where job_id=p_order;
  elsif p_action='start' and job.status='preparing' then
    update store_reef_promo_print_jobs set status='submitting',leased_until=now()+interval '2 minutes',updated_at=clock_timestamp() where job_id=p_order;
  elsif p_action='done' and job.status='submitting' then
    update store_reef_promo_print_jobs set status='submitted',leased_until=null,updated_at=clock_timestamp() where job_id=p_order;
  elsif p_action='block' then
    update store_reef_promo_print_jobs set status='needs_review',issue=left(coalesce(nullif(p_issue,''),'Check the Epson printer.'),500),
      leased_until=null,updated_at=clock_timestamp() where job_id=p_order;
  else raise exception 'Invalid promo print transition'; end if;
  return true;
end $$;

-- Both a successful spool acknowledgement and operator confirmation transition
-- to submitted. The first such transition starts a manual sheet's 30-day window.
create or replace function public.activate_manual_reef_promo_print() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  update store_reef_promo_manual_batches set valid_from=now() where id=new.manual_batch_id and valid_from is null;
  return new;
end $$;
drop trigger if exists activate_manual_reef_promo_print on public.store_reef_promo_print_jobs;
create trigger activate_manual_reef_promo_print after update of status on public.store_reef_promo_print_jobs
  for each row when (new.manual_batch_id is not null and new.status='submitted' and old.status<>'submitted')
  execute function public.activate_manual_reef_promo_print();

drop function if exists public.admin_store_reef_promo_print(uuid,text,timestamptz);
create or replace function public.admin_store_reef_promo_print(p_order uuid,p_action text,p_expected timestamptz,p_kind text default 'order')
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare job store_reef_promo_print_jobs; purchase store_orders;
begin
  select * into purchase from store_orders where id=p_order for share;
  select * into job from store_reef_promo_print_jobs where job_id=p_order and job_kind=p_kind for update;
  if not found or job.updated_at is distinct from p_expected then
    raise exception 'Reload the % to see the current print status',case when p_kind='manual' then 'sheet' else 'order' end;
  end if;
  if p_action='reprint' and job.offer_version=2 and job.status in ('submitted','needs_review')
     and (job.manual_batch_id is not null or store_reef_promo_printable(purchase)) then
    update store_reef_promo_print_jobs set status='queued',issue=null,lease_token=null,leased_until=null,updated_at=clock_timestamp()
      where job_id=p_order returning * into job;
  elsif p_action='confirm' and job.status='needs_review' then
    update store_reef_promo_print_jobs set status='submitted',issue=null,lease_token=null,leased_until=null,updated_at=clock_timestamp()
      where job_id=p_order returning * into job;
  else raise exception 'This % is not available for that print action',case when p_kind='manual' then 'sheet' else 'order' end; end if;
  if job.manual_batch_id is not null then return manual_reef_promo_print_summary(job); end if;
  return jsonb_build_object('status',job.status,'sheet_count',job.sheet_count,'issue',job.issue,'updated_at',job.updated_at);
end $$;

drop function if exists public.check_store_reef_promo_contract_v1();
create or replace function public.check_store_reef_promo_contract_v3() returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
  select public.store_reef_promo_pack_count('starter-kit', 'SP-KIT-STARTER')=6
    and public.store_reef_promo_pack_count('blue-water','SP-DECK-BLUE-WATER')=0
    and exists(select 1 from pg_trigger where tgrelid='public.store_orders'::regclass and tgname='enqueue_store_reef_promo_print' and tgenabled<>'D')
    and exists(select 1 from pg_trigger where tgrelid='public.store_orders'::regclass and tgname='update_store_reef_promo_lifecycle' and tgenabled<>'D')
    and exists(select 1 from pg_trigger where tgrelid='public.store_orders'::regclass and tgname='activate_store_reef_promo_codes' and tgenabled<>'D')
    and exists(select 1 from pg_trigger where tgrelid='public.store_reef_promo_print_jobs'::regclass and tgname='activate_manual_reef_promo_print' and tgenabled<>'D')
    and (select count(*)=7 and bool_and(has_function_privilege('service_role',p.oid,'execute') and
        not has_function_privilege('anon',p.oid,'execute') and not has_function_privilege('authenticated',p.oid,'execute'))
      from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
      ('issue_store_promo_codes','reserve_store_order_with_promo_v2','claim_store_reef_promo_print','update_store_reef_promo_print',
       'admin_store_reef_promo_print','request_manual_reef_promo_print','list_manual_reef_promo_prints'))
    and not has_table_privilege('anon','public.store_reef_promo_codes','select')
    and not has_table_privilege('authenticated','public.store_reef_promo_codes','select');
$$;

-- Keep already-deployed readiness clients usable during the upgrade.
create or replace function public.check_store_reef_promo_contract_v2() returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
  select public.check_store_reef_promo_contract_v3();
$$;

revoke all on function public.store_reef_promo_printable(public.store_orders),public.enqueue_store_reef_promo_print(),
  public.activate_manual_reef_promo_print(),public.manual_reef_promo_print_summary(public.store_reef_promo_print_jobs),
  public.request_manual_reef_promo_print(uuid,boolean),public.list_manual_reef_promo_prints(integer),
  public.protect_store_reef_promo_print_release(),public.claim_store_reef_promo_print(uuid,boolean),
  public.update_store_reef_promo_print(uuid,uuid,text,text),public.admin_store_reef_promo_print(uuid,text,timestamptz,text),
  public.check_store_reef_promo_contract_v3(),public.check_store_reef_promo_contract_v2() from public,anon,authenticated;
grant execute on function public.claim_store_reef_promo_print(uuid,boolean),public.update_store_reef_promo_print(uuid,uuid,text,text),
  public.request_manual_reef_promo_print(uuid,boolean),public.list_manual_reef_promo_prints(integer),
  public.admin_store_reef_promo_print(uuid,text,timestamptz,text),public.check_store_reef_promo_contract_v3(),
  public.check_store_reef_promo_contract_v2() to service_role;
notify pgrst,'reload schema';
commit;
