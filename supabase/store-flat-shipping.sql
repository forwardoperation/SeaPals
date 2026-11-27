-- Apply before deploying flat shipping to a store with the binder migration.
-- Extend only the binder reservation check so old and new checkouts can overlap.
do $migration$
declare
  reservation regprocedure := 'public.reserve_store_order_inventory(uuid,uuid,text,text,boolean,integer,text,text,integer,integer,text,text,text,text,integer,integer,timestamptz,jsonb)'::regprocedure;
  definition text := pg_get_functiondef(reservation);
  old_check text := $old$p_fulfillment_option_id = 'standard' and p_fulfillment_method = 'shipping' and p_shipping_cents = 999)$old$;
  new_check text := $new$p_fulfillment_option_id = 'standard' and p_fulfillment_method = 'shipping' and p_shipping_cents in (999, 1000))$new$;
begin
  if strpos(definition, new_check) > 0 then
    return;
  end if;
  if strpos(definition, old_check) = 0 then
    raise exception 'Expected binder shipping check is missing from reserve_store_order_inventory';
  end if;
  execute replace(definition, old_check, new_check);
end
$migration$;
