-- Increment 11 on disposable PostgreSQL after 00014.
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000251');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000251');
insert into public.activities(id,owner_id,title,description,type,priority,rank,status,estimate_points)
 values('30000000-0000-0000-0000-000000000251','00000000-0000-0000-0000-000000000251','Story Ready',E'Sommario\nAcceptance Criteria:\n- Risultato','story','high',1024,'todo',3);
insert into public.activities(id,owner_id,title,type,priority,rank,status,estimate_minutes)
 values('30000000-0000-0000-0000-000000000252','00000000-0000-0000-0000-000000000251','Task','task','medium',2048,'todo',90);

do $$ begin
  if has_table_privilege('authenticated','public.sprint_plans','INSERT') or
    has_table_privilege('authenticated','public.sprint_planning_drafts','UPDATE') or
    has_table_privilege('anon','public.sprint_replans','SELECT') or
    has_function_privilege('authenticated','public.apply_planning_operation(uuid,text,jsonb,jsonb)','EXECUTE') then
    raise exception 'Planning grants too broad'; end if;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000251',false);
do $$ declare v_result jsonb;
begin
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000251','sprint_create',
    jsonb_build_object('id','20000000-0000-0000-0000-000000000251','fields',jsonb_build_object('starts_on',current_date,'ends_on',current_date+6,'goal','Vecchio','capacity_minutes',100,'capacity_sp',5)),'{}');
  if v_result->>'reason'<>'planning_required' then raise exception 'Legacy create bypassed Planning'; end if;
  begin
    insert into public.sprints(id,owner_id,starts_on,ends_on,goal,capacity_minutes,capacity_sp)
      values('20000000-0000-0000-0000-000000000251','00000000-0000-0000-0000-000000000251',current_date,current_date+6,'Diretto',100,3);
    raise exception 'Direct active insert bypassed Planning';
  exception when others then if sqlerrm='Direct active insert bypassed Planning' then raise; end if; end;
end $$;
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000251',false);
create temporary table planning_test_content as select jsonb_build_object(
  'starts_on',current_date,'ends_on',current_date+6,'goal','Consegnare il risultato',
  'capacity_minutes',120,'capacity_sp',4,'selected_ids',jsonb_build_array(
    '30000000-0000-0000-0000-000000000251','30000000-0000-0000-0000-000000000252'),
  'target_sprint_id',null,'baseline',public.planning_baseline(),
  'forecast',jsonb_build_object('suggested_sp',null,'source_sprint_ids','[]'::jsonb),
  'confirmed_overrun',false) as content;
grant select on planning_test_content to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000251',false);
do $$ declare v_content jsonb:=(select content from planning_test_content); v_result jsonb;
begin
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000252','planning_save',
    jsonb_build_object('content',v_content),'{"revision":0}');
  if v_result->>'status'<>'applied' then raise exception 'Planning save failed: %',v_result; end if;
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000252','planning_save',
    jsonb_build_object('content',v_content),'{"revision":0}');
  if v_result->>'status'<>'applied' or (select revision from public.sprint_planning_drafts where owner_id='00000000-0000-0000-0000-000000000251')<>1 then
    raise exception 'Planning save retry duplicated draft'; end if;
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000253','planning_activate',
    jsonb_build_object('content',v_content,'new_sprint_id','20000000-0000-0000-0000-000000000251'),
    jsonb_build_object('revision',1,'baseline',v_content->'baseline'));
  if v_result->>'status'<>'applied' then raise exception 'Planning activation failed: %',v_result; end if;
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000253','planning_activate',
    jsonb_build_object('content',v_content,'new_sprint_id','20000000-0000-0000-0000-000000000251'),
    jsonb_build_object('revision',1,'baseline',v_content->'baseline'));
  if v_result->>'status'<>'applied' or
    (select count(*) from public.sprint_activities where sprint_id='20000000-0000-0000-0000-000000000251')<>2 or
    (select count(*) from public.sprint_plans where sprint_id='20000000-0000-0000-0000-000000000251')<>1 or
    (select snapshot->>'goal' from public.sprint_plans where sprint_id='20000000-0000-0000-0000-000000000251')<>'Consegnare il risultato' then
    raise exception 'Planning activation not atomic/idempotent'; end if;
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000254','sprint_activate_draft',
    '{"id":"20000000-0000-0000-0000-000000000251"}'::jsonb,'{}');
  if v_result->>'reason'<>'planning_required' then raise exception 'Legacy draft activation bypassed Planning'; end if;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000251',false);
do $$ declare v_result jsonb; v_version bigint;
begin
  select sync_version into v_version from public.sprints where id='20000000-0000-0000-0000-000000000251';
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000255','planning_replan',
    jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000251','remaining_minutes',60,
      'source','manual','changes',jsonb_build_array(jsonb_build_object('activity_id','30000000-0000-0000-0000-000000000252','action','remove'))),
    jsonb_build_object('sprint_version',v_version,
      'activities',jsonb_build_array(jsonb_build_object('id','30000000-0000-0000-0000-000000000252',
        'version',(select sync_version from public.activities where id='30000000-0000-0000-0000-000000000252')))));
  if v_result->>'status'<>'applied' or
    (select count(*) from public.sprint_activities where sprint_id='20000000-0000-0000-0000-000000000251')<>1 or
    (select count(*) from public.sprint_replans where sprint_id='20000000-0000-0000-0000-000000000251')<>1 or
    (select jsonb_array_length(snapshot->'activities') from public.sprint_plans where sprint_id='20000000-0000-0000-0000-000000000251')<>2 then
    raise exception 'Replan damaged initial snapshot'; end if;
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000256','planning_replan',
    '{"sprint_id":"20000000-0000-0000-0000-000000000251","remaining_minutes":30,"source":"manual","changes":[]}'::jsonb,
    jsonb_build_object('sprint_version',v_version,'activities','[]'::jsonb));
  if v_result->>'reason'<>'replan_sprint_changed' then raise exception 'Stale replan was applied'; end if;
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000257','planning_replan',
    '{"sprint_id":"20000000-0000-0000-0000-000000000251","remaining_minutes":45,"source":"manual","changes":[]}'::jsonb,
    jsonb_build_object('sprint_version',(select sync_version from public.sprints where id='20000000-0000-0000-0000-000000000251'),'activities','[]'::jsonb));
  if v_result->>'status'<>'applied' or (select sync_version from public.sprints where id='20000000-0000-0000-0000-000000000251')<=v_version+1 then
    raise exception 'Capacity-only replan did not advance version'; end if;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000181',false);
do $$ begin
  if exists(select 1 from public.sprint_plans where sprint_id='20000000-0000-0000-0000-000000000251') or
    exists(select 1 from public.sprint_planning_drafts where owner_id='00000000-0000-0000-0000-000000000251') or
    exists(select 1 from public.sprint_replans where sprint_id='20000000-0000-0000-0000-000000000251') then
    raise exception 'Planning RLS exposed another owner'; end if;
end $$;
reset role;
