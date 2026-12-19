begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000091'),
  ('00000000-0000-0000-0000-000000000092'),('00000000-0000-0000-0000-000000000093');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000091'),
  ('00000000-0000-0000-0000-000000000092');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000091',false);
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000091","role":"authenticated"}',false);
do $$ begin
  if has_function_privilege('authenticated','public.reserve_ai_usage(uuid,uuid,text,text,text,bigint)','execute') or
    has_function_privilege('authenticated','public.finish_ai_usage(uuid,bigint,boolean)','execute') then
    raise exception 'Authenticated RPC grant exposed';
  end if;
  begin
    perform public.reserve_ai_usage('40000000-0000-0000-0000-000000000091',auth.uid(),
      'preview','text','mock',100000);
    raise exception 'Authenticated client reserved budget';
  exception when others then if sqlerrm='Authenticated client reserved budget' then raise; end if; end;
  begin
    perform public.finish_ai_usage('40000000-0000-0000-0000-000000000091',1,false);
    raise exception 'Authenticated client settled budget';
  exception when others then if sqlerrm='Authenticated client settled budget' then raise; end if; end;
  perform set_config('request.jwt.claims','{"role":"service_role"}',false);
  begin
    perform public.reserve_ai_usage('40000000-0000-0000-0000-000000000091',auth.uid(),
      'preview','text','mock',1);
    raise exception 'Spoofed JWT setting bypassed grant';
  exception when others then if sqlerrm='Spoofed JWT setting bypassed grant' then raise; end if; end;
  perform set_config('request.jwt.claims','{"role":"authenticated"}',false);
  begin
    insert into public.ai_usage(request_id,owner_id,environment,month_utc,kind,model,reserved_microusd)
      values ('40000000-0000-0000-0000-000000000091',auth.uid(),'preview',current_date,'text','mock',1);
    raise exception 'Authenticated client wrote usage';
  exception when others then if sqlerrm='Authenticated client wrote usage' then raise; end if; end;
end $$;
reset role;
set role anon;
select set_config('request.jwt.claims','{"role":"anon"}',false);
do $$ begin
  if has_function_privilege('anon','public.reserve_ai_usage(uuid,uuid,text,text,text,bigint)','execute') or
    has_function_privilege('anon','public.finish_ai_usage(uuid,bigint,boolean)','execute') then
    raise exception 'Anon RPC grant exposed';
  end if;
  begin
    perform public.reserve_ai_usage('40000000-0000-0000-0000-000000000091',
      '00000000-0000-0000-0000-000000000091','preview','text','mock',1);
    raise exception 'Anon client reserved budget';
  exception when others then if sqlerrm='Anon client reserved budget' then raise; end if; end;
  begin
    perform public.finish_ai_usage('40000000-0000-0000-0000-000000000091',1,false);
    raise exception 'Anon client settled budget';
  exception when others then if sqlerrm='Anon client settled budget' then raise; end if; end;
end $$;
reset role;
set role service_role;
select set_config('request.jwt.claim.role','authenticated',false);
select set_config('request.jwt.claims','{"role":"service_role"}',false);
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
  perform public.finish_ai_usage('40000000-0000-0000-0000-000000000092',600000,false);
  if not exists (select 1 from public.ai_usage where request_id='40000000-0000-0000-0000-000000000092'
    and actual_microusd=600000 and reserved_microusd=500000 and overrun) then
    raise exception 'Actual overrun was truncated';
  end if;
  v := public.reserve_ai_usage('40000000-0000-0000-0000-000000000096',
    '00000000-0000-0000-0000-000000000091','preview','text','mock',1);
  if v->>'status'<>'budget_blocked' then raise exception 'Overrun did not block new requests: %',v; end if;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000091',false);
select set_config('request.jwt.claims','{"role":"authenticated"}',false);
do $$ begin
  if (select count(*) from public.ai_usage)<>1 then raise exception 'Usage owner isolation failed'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000093',false);
do $$ begin
  if (select count(*) from public.ai_usage)<>0 then raise exception 'Unauthorized usage read'; end if;
end $$;
reset role;
rollback;
