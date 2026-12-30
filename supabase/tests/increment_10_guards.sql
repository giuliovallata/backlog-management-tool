set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000228',false);
do $$ declare v_content jsonb := (select content from public.review_test_payload where sprint_id='20000000-0000-0000-0000-000000000228'); v_result jsonb;
begin
  v_result := public.apply_offline_operation('40000000-0000-0000-0000-000000000228','review_finalize',
    jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000228','content',v_content),
    jsonb_build_object('revision',1,'baseline',v_content->'baseline'));
  if v_result->>'reason'<>'review_decisions_incomplete' then raise exception 'Missing decision accepted: %',v_result; end if;
  update public.sprints set goal='Nuovo Goal' where id='20000000-0000-0000-0000-000000000228';
  v_result := public.apply_offline_operation('40000000-0000-0000-0000-000000000230','review_finalize',
    jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000228','content',v_content),
    jsonb_build_object('revision',1,'baseline',v_content->'baseline'));
  if v_result->>'reason'<>'review_snapshot_changed' then raise exception 'Stale baseline accepted: %',v_result; end if;
  if exists(select 1 from public.sync_receipts where operation_id in ('40000000-0000-0000-0000-000000000228','40000000-0000-0000-0000-000000000230')) then
    raise exception 'Rejected Review wrote a receipt'; end if;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000229',false);
do $$ declare v_content jsonb := (select content from public.review_test_payload where sprint_id='20000000-0000-0000-0000-000000000229'); v_result jsonb;
begin
  v_result := public.apply_offline_operation('40000000-0000-0000-0000-000000000229','review_finalize',
    jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000229','content',v_content),
    jsonb_build_object('revision',1,'baseline',v_content->'baseline'));
  if v_result->>'reason'<>'review_wip_active' then raise exception 'Active timer accepted: %',v_result; end if;
  if (select count(*) from public.time_sessions where owner_id='00000000-0000-0000-0000-000000000229' and ended_at is null)<>1 or
    (select status from public.activities where id='30000000-0000-0000-0000-000000000229')<>'in_progress' then
    raise exception 'Rejected Review changed WIP or timer'; end if;
end $$;
reset role;
