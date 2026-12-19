do $$ begin
  if not exists (select 1 from public.ai_usage where request_id='40000000-0000-0000-0000-000000000097'
    and actual_microusd=120000 and reserved_microusd=100000 and overrun) then
    raise exception 'Existing actual overrun was not preserved';
  end if;
end $$;
set role service_role;
select set_config('request.jwt.claim.role','',false);
select set_config('request.jwt.claims','{"role":"service_role"}',false);
do $$ declare v jsonb; begin
  v := public.reserve_ai_usage('40000000-0000-0000-0000-000000000098',
    '00000000-0000-0000-0000-000000000097','preview','text','mock',1);
  if v->>'status'<>'budget_blocked' then raise exception 'Pre-upgrade overrun did not block new requests'; end if;
end $$;
select set_config('request.jwt.claims','',false);
select set_config('request.jwt.claim.role','service_role',false);
do $$ declare v jsonb; begin
  v := public.reserve_ai_usage('40000000-0000-0000-0000-000000000099',
    '00000000-0000-0000-0000-000000000097','production','text','mock',1);
  if v->>'status'<>'reserved' then raise exception 'Legacy JWT role fallback failed'; end if;
end $$;
reset role;
