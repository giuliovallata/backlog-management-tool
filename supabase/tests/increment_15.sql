-- Migration, RLS, new-child atomicity, direct Story membership, guided Planning, values.
do $$ begin
  if (select count(*) from public.sprint_activities where sprint_id='20000000-0000-0000-0000-000000000301')<>2 then
    raise exception 'Backfill child absent'; end if;
  if exists((select * from public.inc15_closed_before except
    select sa.sprint_id,sa.activity_id,sa.closed_snapshot from public.sprint_activities sa join public.sprints s on s.id=sa.sprint_id where s.lifecycle_state='closed')
    union all
    (select sa.sprint_id,sa.activity_id,sa.closed_snapshot from public.sprint_activities sa join public.sprints s on s.id=sa.sprint_id where s.lifecycle_state='closed'
     except select * from public.inc15_closed_before)) then raise exception 'Closed history modified'; end if;
  if has_function_privilege('authenticated','public.include_story_subtasks()','EXECUTE') or
    has_function_privilege('anon','public.include_new_subtask()','EXECUTE') or
    has_function_privilege('authenticated','public.attach_current_vision_to_values()','EXECUTE') then
    raise exception 'Trigger callable directly'; end if;
end $$;
drop table public.inc15_closed_before;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000301',false);
create temporary table inc15_plan as select jsonb_build_object(
  'starts_on',current_date,'ends_on',current_date+6,'goal','Goal',
  'capacity_minutes',120,'capacity_sp',5,'selected_ids',jsonb_build_array('30000000-0000-0000-0000-000000000301','30000000-0000-0000-0000-000000000304'),
  'target_sprint_id','20000000-0000-0000-0000-000000000301','baseline',public.planning_baseline(),
  'forecast',jsonb_build_object('suggested_sp',null,'source_sprint_ids','[]'::jsonb),'confirmed_overrun',false) content;
grant select on inc15_plan to authenticated;
set role authenticated;
do $$ declare v_content jsonb:=(select content from inc15_plan); v_result jsonb; v_fields jsonb;
begin
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000301','planning_save',jsonb_build_object('content',v_content),'{"revision":0}');
  if v_result->>'status'<>'applied' then raise exception 'Planning draft failed: %',v_result; end if;
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000302','planning_activate',jsonb_build_object('content',v_content,'new_sprint_id','20000000-0000-0000-0000-000000000301'),jsonb_build_object('revision',1,'baseline',v_content->'baseline'));
  if v_result->>'status'<>'applied' then raise exception 'Planning activation failed: %',v_result; end if;
  if (select count(*) from public.sprint_activities where sprint_id='20000000-0000-0000-0000-000000000301')<>4 or
    (select jsonb_array_length(snapshot->'activities') from public.sprint_plans where sprint_id='20000000-0000-0000-0000-000000000301')<>4 then raise exception 'Children not included in initial plan'; end if;
  v_fields:=jsonb_build_object('title','Nuovo figlio','description','','parent_id','30000000-0000-0000-0000-000000000301','type','subtask','priority','medium','estimate_minutes',null,'estimate_points',null);
  for i in 1..2 loop
    v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000303','activity_create',jsonb_build_object('id','30000000-0000-0000-0000-000000000303','fields',v_fields),'{}');
    if v_result->>'status'<>'applied' then raise exception 'Child create failed: %',v_result; end if;
  end loop;
  if (select count(*) from public.sprint_activities where activity_id='30000000-0000-0000-0000-000000000303')<>1 or
    exists(select 1 from public.time_sessions where activity_id='30000000-0000-0000-0000-000000000303') then raise exception 'Child membership not atomic/idempotent'; end if;
  v_result:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000304','strategy_create',
    jsonb_build_object('id','60000000-0000-0000-0000-000000000302','fields',jsonb_build_object('kind','values','title','Valori personali','description',E'Famiglia\nCrescita','due_date',current_date)),'{}');
  if v_result->>'status'<>'applied' or not exists(select 1 from public.strategic_nodes where id='60000000-0000-0000-0000-000000000301' and parent_id='60000000-0000-0000-0000-000000000302' and description='Testo da mantenere') then raise exception 'Vision hierarchy lost: %',v_result; end if;
  begin
    perform public.apply_strategic_operation('40000000-0000-0000-0000-000000000305','strategy_create',
      jsonb_build_object('id','60000000-0000-0000-0000-000000000303','fields',jsonb_build_object('kind','values','title','Valori personali','description','Altro','due_date',current_date)),'{}');
    raise exception 'Duplicate Values allowed';
  exception when unique_violation then null; end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000302',false);
do $$ begin
  if exists(select 1 from public.strategic_nodes where owner_id='00000000-0000-0000-0000-000000000301') or
    exists(select 1 from public.sprint_activities where owner_id='00000000-0000-0000-0000-000000000301') then
    raise exception 'Cross-owner visibility'; end if;
end $$;
reset role;
