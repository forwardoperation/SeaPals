-- Apply after store-preorders.sql.
begin;

-- Upgrade the existing v7 RPC in place while preserving subsequent binder and
-- shipping fixes. A direct older checkout must reject a promo cart replay.
do $migration$
declare
  reservation regprocedure := 'public.reserve_store_order_inventory(uuid,uuid,text,text,boolean,integer,text,text,integer,integer,text,text,text,text,integer,integer,timestamptz,jsonb)'::regprocedure;
  definition text := pg_get_functiondef(reservation);
  anchor text := '  -- Serialize identical HTTP request IDs before checking the unique index.';
  marker text := $marker$  if p_items #>> '{0,reef_promo_reserved}' = 'true' then
    v_request_snapshot := v_request_snapshot || '{"reef_promo_reserved":true}'::jsonb;
  end if;$marker$;
begin
  if strpos(definition, marker) = 0 then
    if strpos(definition, anchor) = 0 then raise exception 'Expected v7 reservation fingerprint is missing'; end if;
    execute replace(definition, anchor, marker || chr(10) || anchor);
  end if;
end $migration$;

alter table public.store_orders add column if not exists reef_promo_valid_from timestamptz;

create table if not exists public.store_reef_promo_manual_batches (
  id uuid primary key default gen_random_uuid(),
  request_id uuid unique not null,
  livemode boolean not null,
  valid_from timestamptz
);
-- This UUID prefix is the reference printed on the sheet and shown to staff.
create unique index if not exists store_reef_promo_manual_ref on public.store_reef_promo_manual_batches
  ((left(id::text,8)));
alter table public.store_reef_promo_manual_batches enable row level security;
revoke all on public.store_reef_promo_manual_batches from public, anon, authenticated, service_role;

create table if not exists public.store_reef_promo_codes (
  code text primary key check (code ~ '^[0-9A-F]{16}$'),
  source_order_id uuid not null references public.store_orders(id),
  product_id text not null,
  unit_index integer not null check (unit_index between 1 and 8),
  position integer not null check (position between 1 and 6),
  unique (source_order_id, product_id, unit_index, position)
);
alter table public.store_reef_promo_codes add column if not exists manual_batch_id uuid
  references public.store_reef_promo_manual_batches(id);
alter table public.store_reef_promo_codes alter column source_order_id drop not null;
alter table public.store_reef_promo_codes drop constraint if exists store_reef_promo_code_source;
alter table public.store_reef_promo_codes add constraint store_reef_promo_code_source check (
  num_nonnulls(source_order_id,manual_batch_id)=1
  and (manual_batch_id is null or (product_id='starter-kit' and unit_index=1))
);
create unique index if not exists store_reef_promo_manual_code_position
  on public.store_reef_promo_codes(manual_batch_id,position) where manual_batch_id is not null;

-- A deferred FK lets the reservation and its order be created in one transaction.
-- Releasing an unpaid order retains the audit record and frees the printed code.
create table if not exists public.store_reef_promo_redemptions (
  order_id uuid primary key references public.store_orders(id) deferrable initially deferred,
  code text not null references public.store_reef_promo_codes(code),
  pack_count integer not null,
  state text not null default 'reserved' check (state in ('reserved','redeemed','released'))
);
-- Keep the recorded quantities of reservations made under earlier offer terms.
alter table public.store_reef_promo_redemptions drop constraint if exists store_reef_promo_redemptions_pack_count_check;
alter table public.store_reef_promo_redemptions add constraint store_reef_promo_redemptions_pack_count_check
  check (pack_count in (2,4,6));
create unique index if not exists store_reef_promo_one_use
  on public.store_reef_promo_redemptions(code) where state <> 'released';
alter table public.store_reef_promo_codes enable row level security;
alter table public.store_reef_promo_redemptions enable row level security;
revoke all on public.store_reef_promo_codes, public.store_reef_promo_redemptions
  from public, anon, authenticated, service_role;

alter table public.store_order_items add column if not exists is_promo_reward boolean not null default false;
-- The same order may contain both paid and free units of the real Reef Dive Pack SKU.
create unique index if not exists store_order_items_product_reward_idx
  on public.store_order_items(order_id, product_id, is_promo_reward);
alter table public.store_order_items drop constraint if exists store_order_items_order_id_product_id_key;

create or replace function public.store_reef_promo_pack_count(product_id text, sku text)
returns integer language sql immutable set search_path = public, pg_temp as $$
  select case when product_id = 'starter-kit' and sku = 'SP-KIT-STARTER' then 6 else 0 end;
$$;

create or replace function public.store_reef_promo_printable(o public.store_orders) returns boolean
language sql stable set search_path=public,pg_temp as $$
  select o.payment_status='paid' and o.inventory_state='committed' and coalesce(o.amount_refunded_cents,0)=0
    and o.fulfillment_status not in ('cancelled','on_hold')
    and coalesce(o.dispute_status,'') not in ('needs_response','under_review','lost','warning_needs_response','warning_under_review')
    and not exists(select 1 from store_refunds where order_id=o.id and status in ('pending','requires_action','succeeded'));
$$;

create or replace function public.generate_store_reef_promo_sheet(p_order uuid,p_manual_batch uuid,p_unit integer)
returns void language plpgsql set search_path = public, pg_temp as $$
declare
  random_id text;
  candidate text;
begin
  for slot in 1..6 loop
    loop
      -- These 16 hex digits exclude the fixed version and variant bits of a v4 UUID.
      random_id := gen_random_uuid()::text;
      candidate := upper(left(random_id,8) || right(random_id,8));
      insert into store_reef_promo_codes(code,source_order_id,manual_batch_id,product_id,unit_index,position)
      values(candidate,p_order,p_manual_batch,'starter-kit',p_unit,slot) on conflict (code) do nothing;
      exit when found;
    end loop;
  end loop;
end $$;

create or replace function public.read_store_reef_promo_sheets(p_order uuid,p_manual_batch uuid)
returns jsonb language sql stable set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'productId', product_id, 'unitIndex', unit_index, 'codes', codes
  ) order by product_id, unit_index), '[]'::jsonb)
  from (
    select product_id, unit_index,
      jsonb_agg(concat_ws('-',substr(code,1,4),substr(code,5,4),substr(code,9,4),substr(code,13,4)) order by position) as codes
    from store_reef_promo_codes where (source_order_id=p_order or manual_batch_id=p_manual_batch) and product_id='starter-kit'
    group by product_id, unit_index
  ) units;
$$;

create or replace function public.issue_store_promo_codes(p_order uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare purchase store_orders; kit_unit integer;
begin
  select * into purchase from store_orders where id=p_order for update;
  if not found or not store_reef_promo_printable(purchase) then
    raise exception 'A paid customer order is required for promo issuance';
  end if;
  if not exists(select 1 from store_reef_promo_codes where source_order_id=p_order and product_id='starter-kit') then
    for kit_unit in select u from store_order_items i cross join lateral generate_series(1,i.quantity) u
     where i.order_id=p_order and not i.is_promo_reward and i.unit_amount_cents>0
       and store_reef_promo_pack_count(i.product_id,i.sku)>0
    loop perform generate_store_reef_promo_sheet(p_order,null,kit_unit); end loop;
  end if;
  return read_store_reef_promo_sheets(p_order,null);
end $$;

-- The preorder trigger captures the paid cart first. A physical reward travels
-- with the preorder and counts as a regular item in the fulfillment snapshot.
create or replace function public.capture_store_reef_promo_fulfillment()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.fulfillment_type = 'preorder' and exists (
    select 1 from store_reef_promo_redemptions where order_id = new.id
  ) then new.fulfillment_type := 'mixed'; end if;
  return new;
end $$;
drop trigger if exists capture_store_reef_promo_fulfillment on public.store_orders;
create trigger capture_store_reef_promo_fulfillment before insert on public.store_orders
  for each row execute function public.capture_store_reef_promo_fulfillment();

-- Record the first handoff independently of when a printer claims the job.
create or replace function public.activate_store_reef_promo_codes()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if old.reef_promo_valid_from is null and new.payment_status = 'paid'
     and new.fulfillment_status is distinct from old.fulfillment_status
     and new.fulfillment_status in ('shipped','ready_for_pickup','picked_up') then
    new.reef_promo_valid_from := now();
  end if;
  return new;
end $$;
drop trigger if exists activate_store_reef_promo_codes on public.store_orders;
create trigger activate_store_reef_promo_codes before update of fulfillment_status on public.store_orders
  for each row execute function public.activate_store_reef_promo_codes();

create or replace function public.update_store_reef_promo_lifecycle()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.inventory_state is distinct from old.inventory_state and new.inventory_state in ('committed','released') then
    update store_reef_promo_redemptions
      set state = case when new.inventory_state = 'committed' then 'redeemed' else 'released' end
      where order_id = new.id and state = 'reserved';
  end if;
  return new;
end $$;
drop trigger if exists update_store_reef_promo_lifecycle on public.store_orders;
create trigger update_store_reef_promo_lifecycle after update of inventory_state on public.store_orders
  for each row execute function public.update_store_reef_promo_lifecycle();

-- Older app instances fall back to ordinary checkout when the old RPC is absent.
drop function if exists public.reserve_store_order_with_promo(
  uuid,uuid,text,text,boolean,integer,text,text,integer,integer,text,text,text,text,integer,integer,timestamptz,jsonb,text
);
create or replace function public.reserve_store_order_with_promo_v2(
  p_order_id uuid, p_checkout_request_id uuid, p_order_number text, p_currency text, p_payment_livemode boolean,
  p_subtotal_cents integer, p_production_option_id text, p_production_option_name text,
  p_production_max_business_days integer, p_production_cents integer,
  p_fulfillment_method text, p_fulfillment_option_id text, p_fulfillment_option_name text, p_pickup_location text,
  p_shipping_cents integer, p_total_cents integer, p_inventory_reserved_until timestamptz,
  p_items jsonb, p_promo_code text
) returns table (
  id uuid, order_number text, inventory_reserved_until timestamptz, inventory_state text,
  production_due_date date, expedited_capacity_state text, checkout_session_id text, checkout_url text,
  created boolean, fulfillment_type text, preorder_campaign_id text, preorder_cutoff_at timestamptz,
  preorder_delivery_by date, preorder_fulfillment_date date, preorder_delivery_guaranteed boolean
) language plpgsql security definer set search_path = public, pg_temp as $$
declare
  input_code text := upper(regexp_replace(p_promo_code, '[[:space:]-]', '', 'g'));
  prior_order uuid;
  prior_code text;
  prior_reward_size integer;
  reward_size integer;
  reservation record;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_checkout_request_id::text, 0));
  select o.id, r.code, r.pack_count into prior_order, prior_code, prior_reward_size from store_orders o
    left join store_reef_promo_redemptions r on r.order_id = o.id
    where o.checkout_request_id = p_checkout_request_id;
  if prior_order is not null then
    if input_code is distinct from prior_code or (prior_code is not null and prior_reward_size <> 6) then
      raise exception 'store_checkout_request_conflict';
    end if;
  elsif input_code is not null then
    if length(p_promo_code) > 80 or input_code !~ '^[0-9A-F]{16}$' or not exists (
      select 1 from store_reef_promo_codes c
        left join store_orders source on source.id=c.source_order_id
        left join store_reef_promo_manual_batches batch on batch.id=c.manual_batch_id
       where c.code=input_code and c.product_id='starter-kit'
         and coalesce(source.payment_livemode,batch.livemode)=p_payment_livemode
         and coalesce(source.reef_promo_valid_from,batch.valid_from)<=now()
         and now()<coalesce(source.reef_promo_valid_from,batch.valid_from)+interval '30 days'
         and (batch.id is not null or store_reef_promo_printable(source))
    ) then raise exception 'store_promo_unavailable'; end if;
    select max(store_reef_promo_pack_count(item->>'product_id',item->>'sku')) into reward_size
      from jsonb_array_elements(p_items) as item where (item->>'unit_amount_cents')::integer > 0;
    if coalesce(reward_size,0) = 0 then raise exception 'store_promo_ineligible'; end if;
    if p_production_option_id = 'expedited-production' and exists (
      select 1 from jsonb_array_elements(p_items) as item
      where store_product_is_preorder(item->>'product_id',item->>'sku')
    ) then raise exception 'store_preorder_expedited_unavailable'; end if;

    insert into store_reef_promo_redemptions(order_id,code,pack_count) values(p_order_id,input_code,reward_size)
      on conflict (code) where state <> 'released' do nothing;
    if not found then raise exception 'store_promo_unavailable'; end if;

    -- Lock the combined paid and free SKU set in the same order used by paid checkouts,
    -- webhooks and reconciliation, including when the buyer also purchases Reef packs.
    perform 1 from store_inventory inv
      where inv.sku = 'SP-PACK-REEF' or inv.sku in (select item->>'sku' from jsonb_array_elements(p_items) item)
      order by inv.sku for update;
  end if;

  if input_code is not null then
    p_items := jsonb_set(p_items, '{0,reef_promo_reserved}', 'true'::jsonb);
  end if;
  select * into strict reservation from reserve_store_order_with_preorders(
    p_order_id,p_checkout_request_id,p_order_number,p_currency,p_payment_livemode,p_subtotal_cents,
    p_production_option_id,p_production_option_name,p_production_max_business_days,p_production_cents,
    p_fulfillment_method,p_fulfillment_option_id,p_fulfillment_option_name,p_pickup_location,
    p_shipping_cents,p_total_cents,p_inventory_reserved_until,p_items
  );
  if reward_size is not null then
    update store_inventory set reserved_quantity = reserved_quantity + reward_size
      where sku = 'SP-PACK-REEF' and on_hand_quantity - reserved_quantity >= reward_size;
    if not found then raise exception 'store_inventory_unavailable'; end if;
    insert into store_order_items(order_id,product_id,product_category,sku,product_name,quantity,
                                  unit_amount_cents,line_total_cents,is_promo_reward)
      values(reservation.id,'reef-dive-pack','dive-packs','SP-PACK-REEF','Reef Dive Pack (promo)',reward_size,0,0,true);
  end if;
  return query select reservation.id,reservation.order_number,reservation.inventory_reserved_until,
    reservation.inventory_state,reservation.production_due_date,reservation.expedited_capacity_state,
    reservation.checkout_session_id,reservation.checkout_url,reservation.created,reservation.fulfillment_type,
    reservation.preorder_campaign_id,reservation.preorder_cutoff_at,reservation.preorder_delivery_by,
    reservation.preorder_fulfillment_date,reservation.preorder_delivery_guaranteed;
end $$;

revoke all on function public.store_reef_promo_pack_count(text,text), public.store_reef_promo_printable(public.store_orders),
  public.generate_store_reef_promo_sheet(uuid,uuid,integer), public.read_store_reef_promo_sheets(uuid,uuid),
  public.capture_store_reef_promo_fulfillment(), public.activate_store_reef_promo_codes(), public.update_store_reef_promo_lifecycle(),
  public.issue_store_promo_codes(uuid), public.reserve_store_order_with_promo_v2(
    uuid,uuid,text,text,boolean,integer,text,text,integer,integer,text,text,text,text,integer,integer,timestamptz,jsonb,text
  ) from public, anon, authenticated, service_role;
grant execute on function public.issue_store_promo_codes(uuid), public.reserve_store_order_with_promo_v2(
    uuid,uuid,text,text,boolean,integer,text,text,integer,integer,text,text,text,text,integer,integer,timestamptz,jsonb,text
  ) to service_role;
notify pgrst, 'reload schema';
commit;
