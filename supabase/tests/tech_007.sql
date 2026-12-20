begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000095');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000095');

set role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated"}',false);
do $$ begin
  if has_function_privilege('authenticated','public.flag_ai_usage_unverified(uuid)','execute') then
    raise exception 'Authenticated can flag usage'; end if;
  begin
    perform public.flag_ai_usage_unverified('40000000-0000-0000-0000-000000000095');
    raise exception 'Authenticated flagged usage';
  exception when others then if sqlerrm='Authenticated flagged usage' then raise; end if; end;
end $$;
reset role;
set role anon;
select set_config('request.jwt.claims','{"role":"anon"}',false);
do $$ begin
  if has_function_privilege('anon','public.flag_ai_usage_unverified(uuid)','execute') then
    raise exception 'Anon can flag usage'; end if;
end $$;
reset role;

set role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',false);
do $$ declare v jsonb; begin
  v:=public.reserve_ai_usage('40000000-0000-0000-0000-000000000095',
    '00000000-0000-0000-0000-000000000095','preview','text','gpt-6-luna',10000);
  if v->>'status'<>'reserved' then raise exception 'Text reserve failed: %',v; end if;
  perform public.finish_ai_usage('40000000-0000-0000-0000-000000000095',1000,false);
  v:=public.reserve_ai_usage('40000000-0000-0000-0000-000000000096',
    '00000000-0000-0000-0000-000000000095','preview','transcription','gpt-transcribe',1875);
  if v->>'status'<>'reserved' then raise exception 'Voice after text blocked: %',v; end if;
  perform public.finish_ai_usage('40000000-0000-0000-0000-000000000096',1500,false);
  if (select sum(actual_microusd) from public.ai_usage)<>2500 then
    raise exception 'Combined text/voice cost incorrect'; end if;
  v:=public.reserve_ai_usage('40000000-0000-0000-0000-000000000097',
    '00000000-0000-0000-0000-000000000095','preview','transcription','gpt-transcribe',750);
  if v->>'status'<>'reserved' then raise exception 'Second voice reserve failed: %',v; end if;
  perform public.flag_ai_usage_unverified('40000000-0000-0000-0000-000000000097');
  if not exists (select 1 from public.ai_usage
      where request_id='40000000-0000-0000-0000-000000000097'
      and state='reserved' and actual_microusd is null and billing_unverified) then
    raise exception 'Unverified charge was invented or not flagged'; end if;
  v:=public.reserve_ai_usage('40000000-0000-0000-0000-000000000098',
    '00000000-0000-0000-0000-000000000095','preview','text','gpt-6-luna',1);
  if v->>'status'<>'budget_blocked' then raise exception 'Unverified usage did not block budget: %',v; end if;
  perform public.finish_ai_usage('40000000-0000-0000-0000-000000000097',200,false);
  v:=public.reserve_ai_usage('40000000-0000-0000-0000-000000000098',
    '00000000-0000-0000-0000-000000000095','preview','text','gpt-6-luna',1);
  if v->>'status'<>'reserved' then raise exception 'Verified usage did not unblock budget: %',v; end if;
end $$;
reset role;
rollback;
