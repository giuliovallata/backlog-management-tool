-- Disposable PostgreSQL after migration 00012.
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000181'),('00000000-0000-0000-0000-000000000182');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000181');
insert into public.sprints(id,owner_id,starts_on,ends_on,capacity_minutes,capacity_sp)
  values ('20000000-0000-0000-0000-000000000181','00000000-0000-0000-0000-000000000181',current_date,current_date+6,480,8);
insert into public.activities(id,owner_id,title,type,description,estimate_points,rank) values
  ('30000000-0000-0000-0000-000000000181','00000000-0000-0000-0000-000000000181','Not Ready','story','Only a summary',3,1024),
  ('30000000-0000-0000-0000-000000000182','00000000-0000-0000-0000-000000000181','Ready','story',E'Summary\n\nAcceptance Criteria:\n- Observable result',2,2048);
insert into public.activities(id,owner_id,title,type,estimate_minutes,rank)
  values ('30000000-0000-0000-0000-000000000183','00000000-0000-0000-0000-000000000181','Task','task',50,3072);
do $$ begin
  if not public.story_is_ready(E'Summary\nAcceptance Criteria:\n- Observable result',2)
    or public.story_is_ready(E'Summary\nAcceptance Criteria:\n- ',2)
    or public.story_is_ready(E'Acceptance Criteria:\n- Result',2)
    or public.story_is_ready('Summary',2)
    or public.story_is_ready(E'Summary\nCriteri di accettazione: ok',null) then
    raise exception 'Ready predicate invalid';
  end if;
  if has_function_privilege('authenticated','public.story_is_ready(text,numeric)','EXECUTE')
    or has_function_privilege('anon','public.story_is_ready(text,numeric)','EXECUTE') then
    raise exception 'Ready helper exposed';
  end if;
  begin
    insert into public.sprint_activities(sprint_id,activity_id,owner_id) values
      ('20000000-0000-0000-0000-000000000181','30000000-0000-0000-0000-000000000181','00000000-0000-0000-0000-000000000181');
    raise exception 'Direct Not Ready insert accepted';
  exception when others then if sqlerrm='Direct Not Ready insert accepted' then raise; end if; end;
  insert into public.sprint_activities(sprint_id,activity_id,owner_id) values
    ('20000000-0000-0000-0000-000000000181','30000000-0000-0000-0000-000000000183','00000000-0000-0000-0000-000000000181');
  begin
    update public.sprint_activities set activity_id='30000000-0000-0000-0000-000000000181'
      where activity_id='30000000-0000-0000-0000-000000000183';
    raise exception 'Direct Not Ready update accepted';
  exception when others then if sqlerrm='Direct Not Ready update accepted' then raise; end if; end;
  if (select count(*) from public.sprint_activities where activity_id='30000000-0000-0000-0000-000000000183')<>1 then
    raise exception 'Rejected link update altered existing link'; end if;
  delete from public.sprint_activities where activity_id='30000000-0000-0000-0000-000000000183';
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000181',false);
do $$ declare sid uuid := '20000000-0000-0000-0000-000000000181'; bad uuid := '30000000-0000-0000-0000-000000000181'; r jsonb; begin
  begin
    perform public.add_sprint_activity(sid,bad);
    raise exception 'RPC Not Ready insert accepted';
  exception when others then if sqlerrm='RPC Not Ready insert accepted' then raise; end if; end;
  begin
    r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000181','sprint_add',
      jsonb_build_object('sprint_id',sid,'activity_id',bad),
      jsonb_build_object('sprint_version',(select sync_version from public.sprints where id=sid),'activity_version',1));
    raise exception 'Replay Not Ready insert accepted: %',r;
  exception when others then if sqlerrm like 'Replay Not Ready insert accepted%' then raise; end if; end;
  begin
    r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000182','transition',
      jsonb_build_object('activity_id',bad,'status','in_progress','at',clock_timestamp(),
        'new_session_id','50000000-0000-0000-0000-000000000181','include_sprint_id',sid),
      jsonb_build_object('target_version',1,'current_id',null,'current_session_id',null,'sprint_id',null,
        'active_sprint_id',sid,'active_sprint_version',(select sync_version from public.sprints where id=sid)));
    raise exception 'Transition Not Ready insert accepted: %',r;
  exception when others then if sqlerrm like 'Transition Not Ready insert accepted%' then raise; end if; end;
  if exists (select 1 from public.sprint_activities where activity_id=bad)
    or exists (select 1 from public.time_sessions where activity_id=bad)
    or (select status from public.activities where id=bad)<>'todo'
    or exists (select 1 from public.sync_receipts where operation_id in
      ('40000000-0000-0000-0000-000000000181','40000000-0000-0000-0000-000000000182')) then
    raise exception 'Rejected insert left side effects';
  end if;
  perform public.add_sprint_activity(sid,'30000000-0000-0000-0000-000000000182');
  perform public.add_sprint_activity(sid,'30000000-0000-0000-0000-000000000183');
  update public.activities set description='No longer Ready' where id='30000000-0000-0000-0000-000000000182';
  if (select count(*) from public.sprint_activities where sprint_id=sid)<>2 then
    raise exception 'Existing links changed after losing Ready'; end if;
  perform public.remove_sprint_activity(sid,'30000000-0000-0000-0000-000000000182');
  begin
    perform public.add_sprint_activity(sid,'30000000-0000-0000-0000-000000000182');
    raise exception 'Reinsert without Ready accepted';
  exception when others then if sqlerrm='Reinsert without Ready accepted' then raise; end if; end;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000182',false);
do $$ begin
  begin
    perform public.add_sprint_activity('20000000-0000-0000-0000-000000000181','30000000-0000-0000-0000-000000000181');
    raise exception 'Unauthorized owner accepted';
  exception when others then if sqlerrm='Unauthorized owner accepted' then raise; end if; end;
end $$;
reset role;
