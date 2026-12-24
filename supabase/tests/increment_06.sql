-- Disposable PostgreSQL after migration 00010.
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000151'),('00000000-0000-0000-0000-000000000152'),('00000000-0000-0000-0000-000000000153');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000151'),('00000000-0000-0000-0000-000000000153');
insert into public.sprints(id,owner_id,starts_on,ends_on,capacity_minutes,capacity_sp)
  values ('20000000-0000-0000-0000-000000000151','00000000-0000-0000-0000-000000000151',current_date,current_date+6,480,5);
insert into public.activities(id,owner_id,title,type,estimate_points,rank)
  values ('30000000-0000-0000-0000-000000000151','00000000-0000-0000-0000-000000000151','Story','story',3,0);
insert into public.activities(id,owner_id,title,type,parent_id,estimate_minutes,rank) values
  ('30000000-0000-0000-0000-000000000152','00000000-0000-0000-0000-000000000151','Child A','subtask','30000000-0000-0000-0000-000000000151',60,0),
  ('30000000-0000-0000-0000-000000000153','00000000-0000-0000-0000-000000000151','Child B','subtask','30000000-0000-0000-0000-000000000151',60,0);
insert into public.activities(id,owner_id,title,type,estimate_minutes,rank)
  values ('30000000-0000-0000-0000-000000000154','00000000-0000-0000-0000-000000000151','Task','task',60,0);
do $$ begin
  if (select count(distinct subtask_rank) from public.activities where parent_id='30000000-0000-0000-0000-000000000151')<>2 then
    raise exception 'Initial child order missing'; end if;
  if has_function_privilege('authenticated','public.transition_activity(uuid,text,boolean,uuid)','EXECUTE') or
    has_function_privilege('authenticated','public.close_sprint(uuid,boolean)','EXECUTE') or
    has_function_privilege('authenticated','public.reorder_activities(text,uuid[])','EXECUTE') or
    has_function_privilege('authenticated','public.apply_offline_operation_inc5(uuid,text,jsonb,jsonb)','EXECUTE') or
    has_function_privilege('anon','public.apply_offline_operation(uuid,text,jsonb,jsonb)','EXECUTE') then
    raise exception 'Legacy privileged RPC still exposed'; end if;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000151',false);
do $$ begin
  begin
    update public.activities set subtask_rank=999 where id='30000000-0000-0000-0000-000000000152';
    raise exception 'Direct child reorder accepted';
  exception when others then if sqlerrm='Direct child reorder accepted' then raise; end if; end;
end $$;
do $$ declare r jsonb; d jsonb; e jsonb; sid uuid := '20000000-0000-0000-0000-000000000151';
  child uuid := '30000000-0000-0000-0000-000000000152'; session_id uuid := '50000000-0000-0000-0000-000000000151';
begin
  d:=jsonb_build_object('activity_id',child,'status','in_progress','at',clock_timestamp(),'new_session_id',session_id);
  e:=jsonb_build_object('target_version',1,'current_id',null,'current_session_id',null,'sprint_id',null,
    'active_sprint_id',sid,'active_sprint_version',1);
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000151','transition',d,e);
  if r->>'reason'<>'sprint_inclusion_required' or exists (select 1 from public.sprint_activities where activity_id=child) then
    raise exception 'Unconfirmed inclusion changed state'; end if;
  d:=d||jsonb_build_object('include_sprint_id',sid);
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000150','transition',d,e||'{"target_version":0}'::jsonb);
  if r->>'reason'<>'activity_changed' or exists (select 1 from public.sprint_activities where activity_id=child)
    or (select sync_version from public.sprints where id=sid)<>1 then
    raise exception 'Failed compound transition left a partial link'; end if;
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000152','transition',d,e);
  if r->>'status'<>'applied' or (select status from public.activities where id=child)<>'in_progress'
    or (select count(*) from public.sprint_activities where sprint_id=sid)<>1
    or (select count(*) from public.time_sessions where id=session_id and sprint_id=sid and ended_at is null)<>1 then
    raise exception 'Compound child transition failed'; end if;
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000152','transition',d,e);
  if r->>'status'<>'applied' or (select count(*) from public.time_sessions where activity_id=child)<>1 then
    raise exception 'Compound retry duplicated session'; end if;
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000153','sprint_close',
    jsonb_build_object('id',sid,'at',clock_timestamp()),'{}'::jsonb);
  if r->>'reason'<>'active_timer_must_stop' then raise exception 'Closed Sprint with active timer'; end if;
  begin
    perform public.remove_sprint_activity(sid,child);
    raise exception 'Removed In Progress child';
  exception when others then if sqlerrm='Removed In Progress child' then raise; end if; end;
end $$;
do $$ declare r jsonb; child uuid := '30000000-0000-0000-0000-000000000152'; sid uuid := '20000000-0000-0000-0000-000000000151'; begin
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000154','transition',
    jsonb_build_object('activity_id',child,'status','done','at',clock_timestamp()),
    jsonb_build_object('target_version',(select sync_version from public.activities where id=child),
      'current_id',child,'current_session_id','50000000-0000-0000-0000-000000000151','sprint_id',sid,
      'active_sprint_id',sid,'active_sprint_version',(select sync_version from public.sprints where id=sid)));
  if r->>'status'<>'applied' or (select count(*) from public.time_sessions where activity_id=child and ended_at is null)<>0 then
    raise exception 'Done transition did not stop timer'; end if;
end $$;
do $$ declare r jsonb; begin
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000155','subtask_reorder',
    '{"parent_id":"30000000-0000-0000-0000-000000000151","ids":["30000000-0000-0000-0000-000000000153","30000000-0000-0000-0000-000000000152"]}',
    jsonb_build_object('order',(select jsonb_agg(jsonb_build_object('id',id,'version',sync_version) order by subtask_rank,created_at,id)
      from public.activities where parent_id='30000000-0000-0000-0000-000000000151')));
  if r->>'status'<>'applied' or (select id from public.activities where parent_id='30000000-0000-0000-0000-000000000151' order by subtask_rank limit 1)<>'30000000-0000-0000-0000-000000000153'::uuid then
    raise exception 'Child reorder failed'; end if;
end $$;
reset role;
insert into public.activities(id,owner_id,title,type,rank,status,legacy_wip,estimate_minutes)
  values ('30000000-0000-0000-0000-000000000155','00000000-0000-0000-0000-000000000151','Legacy','task',0,'in_progress',true,60);
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000151',false);
do $$ declare r jsonb; sid uuid := '20000000-0000-0000-0000-000000000151'; legacy_id uuid := '30000000-0000-0000-0000-000000000155'; begin
  begin
    perform public.regularize_legacy_wip(null);
    raise exception 'Unplanned legacy regularized';
  exception when others then if sqlerrm='Unplanned legacy regularized' then raise; end if; end;
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000160','in_progress_include',
    jsonb_build_object('sprint_id',sid,'activity_id',legacy_id),
    jsonb_build_object('sprint_version',(select sync_version from public.sprints where id=sid),'activity_version',1));
  if r->>'status'<>'applied' or (select count(*) from public.time_sessions where activity_id=legacy_id)<>0 then
    raise exception 'Legacy inclusion opened a timer'; end if;
  perform public.regularize_legacy_wip(null);
  if (select status from public.activities where id=legacy_id)<>'todo' then raise exception 'Legacy stop failed'; end if;
end $$;
reset role;
insert into public.activities(id,owner_id,title,type,rank,estimate_minutes)
  values ('30000000-0000-0000-0000-000000000156','00000000-0000-0000-0000-000000000153','Own task','task',0,30);
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000153',false);
do $$ declare r jsonb; begin
  if exists (select 1 from public.activities where id='30000000-0000-0000-0000-000000000151') then
    raise exception 'Other owner row visible'; end if;
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000161','in_progress_include',
    '{"sprint_id":"20000000-0000-0000-0000-000000000151","activity_id":"30000000-0000-0000-0000-000000000152"}',
    '{"sprint_version":1,"activity_version":1}');
  if r->>'status'<>'conflict' then raise exception 'Other owner inclusion accepted'; end if;
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000162','transition',
    jsonb_build_object('activity_id','30000000-0000-0000-0000-000000000156','status','blocked','at',clock_timestamp()),
    '{"target_version":1,"current_id":null,"current_session_id":null,"sprint_id":null,"active_sprint_id":null,"active_sprint_version":null}');
  if r->>'reason'<>'active_sprint_required' or
    (select status from public.activities where id='30000000-0000-0000-0000-000000000156')<>'todo' then
    raise exception 'No-Sprint transition changed state'; end if;
end $$;
reset role;
set role anon;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000151',false);
do $$ begin
  begin
    perform public.apply_offline_operation('40000000-0000-0000-0000-000000000156','transition','{}','{}');
    raise exception 'Anon operation accepted';
  exception when others then if sqlerrm='Anon operation accepted' then raise; end if; end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000152',false);
do $$ begin
  begin
    perform public.apply_offline_operation('40000000-0000-0000-0000-000000000157','transition','{}','{}');
    raise exception 'Unapproved account accepted';
  exception when others then if sqlerrm='Unapproved account accepted' then raise; end if; end;
end $$;
reset role;
