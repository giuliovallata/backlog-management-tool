-- BUG-009. Fail closed if a queued transition would replace an In Progress
-- activity without an explicit confirmation bound to that activity.
-- Keep the Increment 6 implementation and its receipts unchanged.
alter function public.apply_offline_operation(uuid,text,jsonb,jsonb) rename to apply_offline_operation_inc6;
revoke all on function public.apply_offline_operation_inc6(uuid,text,jsonb,jsonb) from public,authenticated,anon;

create function public.apply_offline_operation(
  p_operation_id uuid,p_kind text,p_data jsonb,p_expected jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := (select auth.uid());
  v_current uuid;
  v_confirmed uuid;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  if p_operation_id is null or p_kind is null or p_data is null then raise exception 'Operazione non valida'; end if;
  if p_kind='transition' and p_data->>'status'='in_progress' then
    perform pg_advisory_xact_lock(hashtextextended(v_owner::text,0));
    -- An already applied receipt must remain idempotent after this upgrade.
    if not exists (select 1 from public.sync_receipts where owner_id=v_owner and operation_id=p_operation_id) then
      select id into v_current from public.activities where owner_id=v_owner and status='in_progress' and archived_at is null;
      v_confirmed := (p_data->>'confirmed_switch_from_id')::uuid;
      if v_current is not null and v_current is distinct from (p_data->>'activity_id')::uuid
        and v_confirmed is distinct from v_current then
        return jsonb_build_object('status','conflict','reason',
          case when v_confirmed is null then 'switch_confirmation_required' else 'wip_changed' end);
      end if;
      if v_current is null and v_confirmed is not null then
        return jsonb_build_object('status','conflict','reason','wip_changed');
      end if;
    end if;
  end if;
  return public.apply_offline_operation_inc6(p_operation_id,p_kind,p_data,p_expected);
end;
$$;
revoke all on function public.apply_offline_operation(uuid,text,jsonb,jsonb) from public,anon;
grant execute on function public.apply_offline_operation(uuid,text,jsonb,jsonb) to authenticated;
