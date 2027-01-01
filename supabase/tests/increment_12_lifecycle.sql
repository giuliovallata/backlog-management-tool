-- Run after the concurrent finalization fixture on an isolated database.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000271',false);
insert into public.sprints(id,owner_id,starts_on,ends_on,goal,capacity_minutes,capacity_sp,lifecycle_state)
  values('20000000-0000-0000-0000-000000000274','00000000-0000-0000-0000-000000000271',
    current_date-1,current_date,'Secondo Goal',120,3,'draft');
insert into public.sprint_plans(sprint_id,owner_id,snapshot) values
  ('20000000-0000-0000-0000-000000000274','00000000-0000-0000-0000-000000000271',
    '{"goal":"Secondo Goal","capacity_minutes":120,"capacity_sp":3,"activities":[]}');
select set_config('app.planning_activating','20000000-0000-0000-0000-000000000274',false);
update public.sprints set lifecycle_state='active' where id='20000000-0000-0000-0000-000000000274';
select set_config('app.planning_activating','',false);
select set_config('app.review_finalizing','20000000-0000-0000-0000-000000000274',false);
update public.sprints set lifecycle_state='closed',closed_at=clock_timestamp()
  where id='20000000-0000-0000-0000-000000000274';
select set_config('app.review_finalizing','',false);
insert into public.sprint_reviews(sprint_id,owner_id,content,before_snapshot,strategy_snapshot,metrics,applied_adaptations,finalized_at)
  values('20000000-0000-0000-0000-000000000274','00000000-0000-0000-0000-000000000271',
    '{"assessment":"achieved","rationale":"Osservato","decisions":{}}','{"activities":[],"sessions":[]}','{}',
    '{"actual_seconds":0,"capacity_minutes":120,"capacity_sp":3,"planned_sp":0,"completed_sp":0,"total_count":0,"completed_count":0,"independent_task_estimate_minutes":0}',
    '[]',clock_timestamp());
create temporary table retro_replacement_payload as select jsonb_build_object(
  'baseline',public.retro_baseline('20000000-0000-0000-0000-000000000274'),
  'answers',jsonb_build_array(jsonb_build_object('text','Focus','none',false),
    jsonb_build_object('text','Interruzioni','none',false),jsonb_build_object('text','Ridurre interruzioni','none',false)),
  'unrecorded','','verification',jsonb_build_object('result','partial','evidence','Un solo blocco verificato','decision','replace'),
  'new_action',jsonb_build_object('problem','Interruzioni','title','Provare blocchi più brevi',
    'expected_result','Continuità','criterion','Due blocchi verificati','priority','none','estimate_minutes',null),
  'no_action_reason','') as content;
grant select on retro_replacement_payload to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000271',false);
do $$ declare v_content jsonb:=(select content from retro_replacement_payload); v_result jsonb;
begin
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000282','retro_save',
    jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000274','content',v_content),'{"revision":0}');
  if v_result->>'status'<>'applied' then raise exception 'Bozza sostitutiva non salvata'; end if;
  begin
    v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000284','retro_finalize',
      jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000274','content',v_content,
        'new_task_id','30000000-0000-0000-0000-000000000271'),
      jsonb_build_object('revision',1,'baseline',v_content->'baseline'));
    raise exception 'Duplicazione Task accettata: %',v_result;
  exception when others then
    if position('Duplicazione Task accettata' in sqlerrm)>0 then raise; end if;
  end;
  if (select cycle_state from public.retro_improvements where id='30000000-0000-0000-0000-000000000271')<>'current' or
    exists(select 1 from public.sprint_retrospectives where sprint_id='20000000-0000-0000-0000-000000000274') then
    raise exception 'Finalizzazione fallita senza rollback'; end if;
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000283','retro_finalize',
    jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000274','content',v_content,
      'new_task_id','30000000-0000-0000-0000-000000000274'),
    jsonb_build_object('revision',1,'baseline',v_content->'baseline'));
  if v_result->>'status'<>'applied' or
    (select count(*) from public.retro_improvements where owner_id='00000000-0000-0000-0000-000000000271' and cycle_state='current')<>1 or
    (select cycle_state from public.retro_improvements where id='30000000-0000-0000-0000-000000000271')<>'closed' or
    not exists(select 1 from public.activities where id='30000000-0000-0000-0000-000000000271') or
    (select previous_action->'action'->>'id' from public.sprint_retrospectives where sprint_id='20000000-0000-0000-0000-000000000274')<>'30000000-0000-0000-0000-000000000271' then
    raise exception 'Sostituzione o storico miglioramento non validi: result %, current %, old %, old task %, previous %',
      v_result,(select count(*) from public.retro_improvements where owner_id='00000000-0000-0000-0000-000000000271' and cycle_state='current'),
      (select cycle_state from public.retro_improvements where id='30000000-0000-0000-0000-000000000271'),
      (select count(*) from public.activities where id='30000000-0000-0000-0000-000000000271'),
      (select previous_action->'action'->>'id' from public.sprint_retrospectives where sprint_id='20000000-0000-0000-0000-000000000274'); end if;
end $$;
reset role;
