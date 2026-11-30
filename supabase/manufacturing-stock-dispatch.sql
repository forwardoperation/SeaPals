-- Apply after manufacturing-dispatch.sql. A kiosk submission is one transaction.
begin;

create or replace function public.manufacturing_build_and_send_stock(p_id uuid, p_items jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare job jsonb;
begin
  perform 1 from public.store_orders where id=p_id for update;
  if found then raise exception 'Job ID reused with different contents'; end if;
  -- The creation function locks the job and checks its saved items even on retry.
  perform public.manufacturing_create_stock_job(p_id, p_items);
  job := public.manufacturing_send_to_printers(p_id);
  return jsonb_build_object(
    'order_id', job->'order_id',
    'display_number', job->'display_number',
    'print_requested_at', job->'print_requested_at'
  );
end $$;

revoke all on function public.manufacturing_build_and_send_stock(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.manufacturing_build_and_send_stock(uuid,jsonb) to service_role;
commit;
