-- One Apple original transaction can only ever belong to one player and SKU.
-- Keep revoked rows so an old signed payload cannot restore a refund.
begin;
create table if not exists public.player_card_entitlements (
  environment text not null check (environment in ('Sandbox','Production')),
  original_id text not null check (original_id ~ '^[0-9]{1,32}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id text not null,
  signed_at bigint not null check (signed_at > 0),
  revoked boolean not null,
  primary key (environment, original_id)
);
create index if not exists player_card_entitlements_owner on public.player_card_entitlements (user_id, environment) where not revoked;
alter table public.player_card_entitlements enable row level security;
revoke all on public.player_card_entitlements from public, anon, authenticated;
grant select, insert, update on public.player_card_entitlements to service_role;

create or replace function public.record_player_card(
  p_environment text, p_original_id text, p_user_id uuid, p_card_id text, p_signed_at bigint, p_revoked boolean
) returns void language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.player_card_entitlements as e (environment,original_id,user_id,card_id,signed_at,revoked)
  values (p_environment,p_original_id,p_user_id,p_card_id,p_signed_at,p_revoked)
  on conflict (environment,original_id) do update
    set signed_at = excluded.signed_at, revoked = excluded.revoked
    where e.user_id = excluded.user_id and e.card_id = excluded.card_id
      and (e.signed_at < excluded.signed_at or (e.signed_at = excluded.signed_at and excluded.revoked));
  if not found and not exists (
    select 1 from public.player_card_entitlements where environment = p_environment
      and original_id = p_original_id and user_id = p_user_id and card_id = p_card_id
  ) then raise exception 'transaction_owner_mismatch'; end if;
end;
$$;
revoke all on function public.record_player_card(text,text,uuid,text,bigint,boolean) from public, anon, authenticated;
grant execute on function public.record_player_card(text,text,uuid,text,bigint,boolean) to service_role;
commit;
