begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000091'),
  ('00000000-0000-0000-0000-000000000092'),('00000000-0000-0000-0000-000000000093');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000091'),
  ('00000000-0000-0000-0000-000000000092');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000091',false);
do $$ begin
  begin
    perform public.reserve_ai_usage('40000000-0000-0000-0000-000000000091',auth.uid(),
      'preview','text','mock',100000);
    raise exception 'Authenticated client reserved budget';
  exception when others then if sqlerrm='Authenticated client reserved budget' then raise; end if; end;
  begin
    insert into public.ai_usage(request_id,owner_id,environment,month_utc,kind,model,reserved_microusd)
      values ('40000000-0000-0000-0000-000000000091',auth.uid(),'preview',current_date,'text','mock',1);
    raise exception 'Authenticated client wrote usage';
  exception when others then if sqlerrm='Authenticated client wrote usage' then raise; end if; end;
end $$;
reset role;
set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
do $$ declare v jsonb; begin
  v := public.reserve_ai_usage('40000000-0000-0000-0000-000000000091',
    '00000000-0000-0000-0000-000000000091','preview','text','mock',600000);
  if v->>'status'<>'reserved' then raise exception 'Preview reservation failed: %',v; end if;
  v := public.reserve_ai_usage('40000000-0000-0000-0000-000000000092',
    '00000000-0000-0000-0000-000000000092','preview','transcription','mock',500000);
  if v->>'status'<>'budget_exhausted' then raise exception 'Combined accounts bypassed cap'; end if;
  perform public.finish_ai_usage('40000000-0000-0000-0000-000000000091',100000,false);
  v := public.reserve_ai_usage('40000000-0000-0000-0000-000000000092',
    '00000000-0000-0000-0000-000000000092','preview','transcription','mock',500000);
  if v->>'status'<>'reserved' then raise exception 'Settlement did not release unused reserve'; end if;
  v := public.reserve_ai_usage('40000000-0000-0000-0000-000000000092',
    '00000000-0000-0000-0000-000000000092','preview','transcription','mock',500000);
  if v->>'status'<>'reserved' or (select count(*) from public.ai_usage)<>2 then
    raise exception 'Reservation retry duplicated usage'; end if;
  begin
    perform public.reserve_ai_usage('40000000-0000-0000-0000-000000000092',
      '00000000-0000-0000-0000-000000000092','preview','text','mock',500000);
    raise exception 'Altered reservation retry accepted';
  exception when others then if sqlerrm='Altered reservation retry accepted' then raise; end if; end;
  begin
    v := public.reserve_ai_usage('40000000-0000-0000-0000-000000000093',
      '00000000-0000-0000-0000-000000000093','preview','text','mock',100000);
    raise exception 'Unauthorized user reservation accepted: %',v;
  exception when others then
    if sqlerrm like 'Unauthorized user reservation accepted:%' then raise; end if;
  end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000091',false);
do $$ begin
  if (select count(*) from public.ai_usage)<>1 then raise exception 'Usage owner isolation failed'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000093',false);
do $$ begin
  if (select count(*) from public.ai_usage)<>0 then raise exception 'Unauthorized usage read'; end if;
end $$;
reset role;
rollback;
