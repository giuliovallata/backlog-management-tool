-- Run only on disposable PostgreSQL after 00016.
do $$ declare v_owner uuid; v_sprint uuid;
begin
  foreach v_owner in array array['00000000-0000-0000-0000-000000000271'::uuid,'00000000-0000-0000-0000-000000000272'::uuid] loop
    v_sprint:=replace(v_owner::text,'00000000-0000-0000-0000-000000000','20000000-0000-0000-0000-000000000')::uuid;
    insert into auth.users(id) values(v_owner);
    insert into public.authorized_users(user_id) values(v_owner);
    insert into public.sprints(id,owner_id,starts_on,ends_on,goal,capacity_minutes,capacity_sp,lifecycle_state)
      values(v_sprint,v_owner,current_date-8,current_date-2,'Goal verificato',120,3,'draft');
    insert into public.sprint_plans(sprint_id,owner_id,snapshot) values(v_sprint,v_owner,'{"goal":"Goal verificato","capacity_minutes":120,"capacity_sp":3,"activities":[]}');
    perform set_config('app.planning_activating',v_sprint::text,true);
    update public.sprints set lifecycle_state='active' where id=v_sprint;
    perform set_config('app.planning_activating','',true);
    perform set_config('app.review_finalizing',v_sprint::text,true);
    update public.sprints set closed_at=clock_timestamp(),lifecycle_state='closed' where id=v_sprint;
    perform set_config('app.review_finalizing','',true);
    insert into public.sprint_reviews(sprint_id,owner_id,content,before_snapshot,strategy_snapshot,metrics,applied_adaptations,finalized_at)
      values(v_sprint,v_owner,'{"assessment":"achieved","rationale":"Verificato","decisions":{}}',
        '{"activities":[],"sessions":[]}','{}','{"actual_seconds":0,"capacity_minutes":120,"capacity_sp":3,"planned_sp":0,"completed_sp":0,"total_count":0,"completed_count":0,"independent_task_estimate_minutes":0}',
        '[]',clock_timestamp());
  end loop;
end $$;

do $$ begin
  if has_table_privilege('authenticated','public.sprint_retrospectives','INSERT') or
    has_table_privilege('authenticated','public.retro_improvements','UPDATE') or
    has_table_privilege('anon','public.sprint_retro_drafts','SELECT') or
    has_function_privilege('authenticated','public.apply_retro_operation(uuid,text,jsonb,jsonb)','EXECUTE') then
    raise exception 'Retro grants too broad'; end if;
  if (select count(*) from public.sprint_reviews where owner_id in ('00000000-0000-0000-0000-000000000271','00000000-0000-0000-0000-000000000272') and retro_required)<>2 then
    raise exception 'Post-upgrade Reviews not marked required'; end if;
  if exists(select 1 from public.sprint_reviews where owner_id='00000000-0000-0000-0000-000000000225' and retro_required) then
    raise exception 'Legacy Review marked required'; end if;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000271',false);
create temporary table retro_test_payload as select jsonb_build_object('baseline',public.retro_baseline('20000000-0000-0000-0000-000000000271'),
  'answers',jsonb_build_array(jsonb_build_object('text','Lavoro focalizzato','none',false),
    jsonb_build_object('text','Interruzioni','none',false),jsonb_build_object('text','Ridurre le interruzioni','none',false)),
  'unrecorded','Interruzione dichiarata dall’utente','verification',null,
  'new_action',jsonb_build_object('problem','Interruzioni','title','Proteggere blocchi di lavoro',
    'expected_result','Meno interruzioni','criterion','Due blocchi senza interruzioni','priority','none','estimate_minutes',null),
  'no_action_reason','') as content;
grant select on retro_test_payload to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000271',false);
do $$ declare v_content jsonb:=(select content from retro_test_payload); v_result jsonb;
begin
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000271','planning_activate','{}','{}');
  if v_result->>'reason'<>'retro_required' then raise exception 'Planning bypassed Retro'; end if;
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000272','retro_save',jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000271','content',v_content),'{"revision":0}');
  if v_result->>'status'<>'applied' then raise exception 'Retro draft failed'; end if;
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000273','retro_finalize',jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000271','content',v_content,'new_task_id','30000000-0000-0000-0000-000000000271'),
    jsonb_build_object('revision',1,'baseline',v_content->'baseline'));
  if v_result->>'status'<>'applied' then raise exception 'Retro finalization failed: %',v_result; end if;
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000273','retro_finalize',jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000271','content',v_content,'new_task_id','30000000-0000-0000-0000-000000000271'),
    jsonb_build_object('revision',1,'baseline',v_content->'baseline'));
  if v_result->>'status'<>'applied' or (select count(*) from public.sprint_retrospectives where owner_id='00000000-0000-0000-0000-000000000271')<>1 or
    (select count(*) from public.retro_improvements where owner_id='00000000-0000-0000-0000-000000000271' and cycle_state='current')<>1 or
    (select count(*) from public.activities where id='30000000-0000-0000-0000-000000000271')<>1 then raise exception 'Retro retry duplicated records'; end if;
  v_result:=public.apply_offline_operation('40000000-0000-0000-0000-000000000274','planning_activate','{}','{}');
  if v_result->>'reason'='retro_required' then raise exception 'Retro gate not released'; end if;
end $$;
reset role;

-- Una risposta invalida non finalizza, non crea Task e non consuma la bozza.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000272',false);
do $$ declare v_content jsonb:=jsonb_set((select content from retro_test_payload),'{baseline}',
  (select content from retro_test_payload)->'baseline'); v_result jsonb;
begin
  v_content:=jsonb_set(jsonb_set(v_content,'{baseline}',jsonb_build_object('review_finalized_at',
    (select finalized_at from public.sprint_reviews where sprint_id='20000000-0000-0000-0000-000000000272'),
    'previous_action',null)),'{answers,0,text}','" "'::jsonb);
  perform public.apply_offline_operation('40000000-0000-0000-0000-000000000279','retro_save',
    jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000272','content',v_content),'{"revision":0}');
  begin
    perform public.apply_offline_operation('40000000-0000-0000-0000-000000000280','retro_finalize',
      jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000272','content',v_content,
        'new_task_id','30000000-0000-0000-0000-000000000279'),
      jsonb_build_object('revision',1,'baseline',v_content->'baseline'));
    raise exception 'Risposta invalida accettata';
  exception when others then
    if sqlerrm='Risposta invalida accettata' then raise; end if;
  end;
  if exists(select 1 from public.activities where id='30000000-0000-0000-0000-000000000279') or
    exists(select 1 from public.sprint_retrospectives where sprint_id='20000000-0000-0000-0000-000000000272') or
    not exists(select 1 from public.sprint_retro_drafts where sprint_id='20000000-0000-0000-0000-000000000272') then
    raise exception 'Retro invalida ha scritto dati parziali'; end if;
  perform public.apply_offline_operation('40000000-0000-0000-0000-000000000281','retro_abandon',
    jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000272'),'{"revision":1}');
end $$;
reset role;

insert into public.sprints(id,owner_id,starts_on,ends_on,goal,capacity_minutes,capacity_sp,lifecycle_state)
  values('20000000-0000-0000-0000-000000000273','00000000-0000-0000-0000-000000000272',
    current_date,current_date+6,'Goal prossimo',120,3,'draft');
insert into public.sprint_plans(sprint_id,owner_id,snapshot) values
  ('20000000-0000-0000-0000-000000000273','00000000-0000-0000-0000-000000000272',
    '{"goal":"Goal prossimo","capacity_minutes":120,"capacity_sp":3,"activities":[]}');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000272',false);
do $$ begin
  perform set_config('app.planning_activating','20000000-0000-0000-0000-000000000273',true);
  begin
    update public.sprints set lifecycle_state='active' where id='20000000-0000-0000-0000-000000000273';
    raise exception 'Guardia Retro non applicata';
  exception when others then
    if position('Sprint Retrospective' in sqlerrm)=0 then raise; end if;
  end;
end $$;
select set_config('app.planning_activating','',false);

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000272',false);
do $$ begin
  if exists(select 1 from public.sprint_retrospectives where owner_id='00000000-0000-0000-0000-000000000271') or
    exists(select 1 from public.retro_improvements where owner_id='00000000-0000-0000-0000-000000000271') then
    raise exception 'Cross-owner Retro read'; end if;
end $$;
reset role;
