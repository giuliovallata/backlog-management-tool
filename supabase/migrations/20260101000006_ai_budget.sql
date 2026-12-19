-- Increment 4. USD micro-units, UTC calendar months. Preview + production <= $5.
create table public.ai_usage (
  request_id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  environment text not null check (environment in ('preview','production')),
  month_utc date not null,
  kind text not null check (kind in ('text','transcription')),
  model text not null check (length(model) between 1 and 80),
  reserved_microusd bigint not null check (reserved_microusd > 0),
  actual_microusd bigint check (actual_microusd >= 0),
  state text not null default 'reserved' check (state in ('reserved','completed','not_sent')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create index ai_usage_month on public.ai_usage(environment,month_utc);
create index ai_usage_rate on public.ai_usage(owner_id,created_at desc);
alter table public.ai_usage enable row level security;
create policy ai_usage_read on public.ai_usage for select to authenticated using
  (owner_id=(select auth.uid()) and (select public.is_authorized()));
grant select on public.ai_usage to authenticated;
grant select on public.ai_usage to service_role;
revoke insert,update,delete,truncate,references,trigger on public.ai_usage from authenticated;
revoke all on public.ai_usage from anon;

create function public.reserve_ai_usage(p_request_id uuid,p_owner uuid,p_environment text,
  p_kind text,p_model text,p_max_microusd bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_month date := date_trunc('month',clock_timestamp() at time zone 'UTC')::date;
  v_cap bigint; v_used bigint; v_existing public.ai_usage%rowtype;
begin
  if current_setting('request.jwt.claim.role',true) is distinct from 'service_role' then raise exception 'Accesso negato'; end if;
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
revoke all on function public.reserve_ai_usage(uuid,uuid,text,text,text,bigint) from public;
grant execute on function public.reserve_ai_usage(uuid,uuid,text,text,text,bigint) to service_role;

create function public.finish_ai_usage(p_request_id uuid,p_actual_microusd bigint,p_not_sent boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare v_row public.ai_usage%rowtype;
begin
  if current_setting('request.jwt.claim.role',true) is distinct from 'service_role' then raise exception 'Accesso negato'; end if;
  select * into v_row from public.ai_usage where request_id=p_request_id for update;
  if not found or v_row.state<>'reserved' then raise exception 'Riserva non disponibile'; end if;
  if p_not_sent then
    update public.ai_usage set state='not_sent',actual_microusd=0,updated_at=clock_timestamp()
      where request_id=p_request_id;
  elsif p_actual_microusd is not null and p_actual_microusd>=0 then
    update public.ai_usage set state='completed',actual_microusd=p_actual_microusd,
      updated_at=clock_timestamp() where request_id=p_request_id;
  else
    raise exception 'Consumo non valido';
  end if;
end;
$$;
revoke all on function public.finish_ai_usage(uuid,bigint,boolean) from public;
grant execute on function public.finish_ai_usage(uuid,bigint,boolean) to service_role;
