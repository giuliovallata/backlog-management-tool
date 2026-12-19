-- TECH-007: mark unexpected provider billing as unresolved without inventing
-- an actual charge. Keep earlier migrations intact and apply after 00007.
alter table public.ai_usage add column if not exists billing_unverified boolean not null default false;

create or replace function public.reserve_ai_usage(p_request_id uuid,p_owner uuid,p_environment text,
  p_kind text,p_model text,p_max_microusd bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_month date := date_trunc('month',clock_timestamp() at time zone 'UTC')::date;
  v_cap bigint; v_used bigint; v_existing public.ai_usage%rowtype;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'Accesso negato'; end if;
  if p_environment not in ('preview','production') or p_kind not in ('text','transcription')
    or p_model is null or length(p_model) not between 1 and 80 or
    p_max_microusd is null or p_max_microusd <= 0 or p_max_microusd > 1000000 or
    not exists (select 1 from public.authorized_users where user_id=p_owner) then
    raise exception 'Richiesta budget non valida';
  end if;
  v_cap := case p_environment when 'preview' then 1000000 else 4000000 end;
  perform pg_advisory_xact_lock(hashtextextended('ai-budget:'||p_environment||':'||v_month::text,0));
  select * into v_existing from public.ai_usage where request_id=p_request_id;
  if found then
    if v_existing.owner_id<>p_owner or v_existing.environment<>p_environment or
      v_existing.kind<>p_kind or v_existing.model<>p_model or v_existing.reserved_microusd<>p_max_microusd then
      raise exception 'ID richiesta riutilizzato';
    end if;
    return jsonb_build_object('status',v_existing.state,'request_id',p_request_id);
  end if;
  if exists (select 1 from public.ai_usage where environment=p_environment and month_utc=v_month
      and (overrun or billing_unverified)) then
    return jsonb_build_object('status','budget_blocked');
  end if;
  if (select count(*) from public.ai_usage where owner_id=p_owner
      and created_at>clock_timestamp()-interval '1 minute')>=10 then
    return jsonb_build_object('status','rate_limited');
  end if;
  select coalesce(sum(case when state='not_sent' then 0
    else coalesce(actual_microusd,reserved_microusd) end),0) into v_used
    from public.ai_usage where environment=p_environment and month_utc=v_month;
  if v_used+p_max_microusd>v_cap then
    return jsonb_build_object('status','budget_exhausted','used_microusd',v_used,'limit_microusd',v_cap);
  end if;
  insert into public.ai_usage(request_id,owner_id,environment,month_utc,kind,model,reserved_microusd)
    values(p_request_id,p_owner,p_environment,v_month,p_kind,p_model,p_max_microusd);
  return jsonb_build_object('status','reserved','request_id',p_request_id,
    'used_microusd',v_used+p_max_microusd,'limit_microusd',v_cap);
end;
$$;

create or replace function public.finish_ai_usage(p_request_id uuid,p_actual_microusd bigint,p_not_sent boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare v_row public.ai_usage%rowtype;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'Accesso negato'; end if;
  select * into v_row from public.ai_usage where request_id=p_request_id;
  if not found then raise exception 'Riserva non disponibile'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ai-budget:'||v_row.environment||':'||v_row.month_utc::text,0));
  select * into v_row from public.ai_usage where request_id=p_request_id for update;
  if v_row.state<>'reserved' then raise exception 'Riserva non disponibile'; end if;
  if p_not_sent then
    update public.ai_usage set state='not_sent',actual_microusd=0,overrun=false,
      billing_unverified=false,updated_at=clock_timestamp()
      where request_id=p_request_id;
  elsif p_actual_microusd is not null and p_actual_microusd>=0 then
    update public.ai_usage set state='completed',actual_microusd=p_actual_microusd,
      overrun=p_actual_microusd>reserved_microusd,billing_unverified=false,updated_at=clock_timestamp()
      where request_id=p_request_id;
  else
    raise exception 'Consumo non valido';
  end if;
end;
$$;

create or replace function public.flag_ai_usage_unverified(p_request_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_row public.ai_usage%rowtype;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'Accesso negato'; end if;
  select * into v_row from public.ai_usage where request_id=p_request_id;
  if not found then raise exception 'Riserva non disponibile'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ai-budget:'||v_row.environment||':'||v_row.month_utc::text,0));
  select * into v_row from public.ai_usage where request_id=p_request_id for update;
  if v_row.state<>'reserved' then raise exception 'Riserva non disponibile'; end if;
  update public.ai_usage set billing_unverified=true,updated_at=clock_timestamp()
    where request_id=p_request_id;
end;
$$;

-- Reassert grants on the replaced functions; never expose them via PUBLIC.
revoke all on function public.reserve_ai_usage(uuid,uuid,text,text,text,bigint) from public,anon,authenticated;
revoke all on function public.finish_ai_usage(uuid,bigint,boolean) from public,anon,authenticated;
revoke all on function public.flag_ai_usage_unverified(uuid) from public,anon,authenticated;
grant execute on function public.reserve_ai_usage(uuid,uuid,text,text,text,bigint) to service_role;
grant execute on function public.finish_ai_usage(uuid,bigint,boolean) to service_role;
grant execute on function public.flag_ai_usage_unverified(uuid) to service_role;
