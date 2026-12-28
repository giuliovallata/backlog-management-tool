-- Disposable PostgreSQL after migration 00011: confirmed WIP switch is atomic.
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000161');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000161');
insert into public.sprints(id,owner_id,starts_on,ends_on,capacity_minutes,capacity_sp)
  values ('20000000-0000-0000-0000-000000000161','00000000-0000-0000-0000-000000000161',current_date,current_date+6,480,5);
insert into public.activities(id,owner_id,title,type,estimate_minutes,rank) values
  ('30000000-0000-0000-0000-000000000161','00000000-0000-0000-0000-000000000161','Task A','task',50,1024),
  ('30000000-0000-0000-0000-000000000162','00000000-0000-0000-0000-000000000161','Task B','task',40,2048);
insert into public.sprint_activities(sprint_id,activity_id,owner_id) values
  ('20000000-0000-0000-0000-000000000161','30000000-0000-0000-0000-000000000161','00000000-0000-0000-0000-000000000161'),
  ('20000000-0000-0000-0000-000000000161','30000000-0000-0000-0000-000000000162','00000000-0000-0000-0000-000000000161');
do $$ begin
  if has_function_privilege('authenticated','public.apply_offline_operation_inc6(uuid,text,jsonb,jsonb)','EXECUTE')
    or has_function_privilege('anon','public.apply_offline_operation(uuid,text,jsonb,jsonb)','EXECUTE')
    or not has_function_privilege('authenticated','public.apply_offline_operation(uuid,text,jsonb,jsonb)','EXECUTE') then
    raise exception 'BUG-009 RPC grants are unsafe';
  end if;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000161',false);
do $$
declare
  a uuid := '30000000-0000-0000-0000-000000000161';
  b uuid := '30000000-0000-0000-0000-000000000162';
  sid uuid := '20000000-0000-0000-0000-000000000161';
  session_a uuid := '50000000-0000-0000-0000-000000000161';
  e jsonb; d jsonb; r jsonb;
begin
  e:=jsonb_build_object('target_version',(select sync_version from public.activities where id=a),
    'current_id',null,'current_session_id',null,'sprint_id',sid,'active_sprint_id',sid,
    'active_sprint_version',(select sync_version from public.sprints where id=sid));
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000161','transition',
    jsonb_build_object('activity_id',a,'status','in_progress','at',clock_timestamp(),'new_session_id',session_a,
      'confirmed_switch_from_id',null),e);
  if r->>'status'<>'applied' then raise exception 'Initial timer did not start: %',r; end if;

  e:=jsonb_build_object('target_version',(select sync_version from public.activities where id=b),
    'current_id',a,'current_session_id',session_a,'sprint_id',sid,'active_sprint_id',sid,
    'active_sprint_version',(select sync_version from public.sprints where id=sid));
  d:=jsonb_build_object('activity_id',b,'status','in_progress','at',clock_timestamp()+interval '1 second',
    'new_session_id','50000000-0000-0000-0000-000000000162');
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000162','transition',d,e);
  if r->>'reason'<>'switch_confirmation_required' then raise exception 'Unconfirmed switch accepted: %',r; end if;
  if (select count(*) from public.sync_receipts where operation_id='40000000-0000-0000-0000-000000000162')<>0
    or (select status from public.activities where id=a)<>'in_progress'
    or (select status from public.activities where id=b)<>'todo'
    or (select count(*) from public.time_sessions where ended_at is null and owner_id='00000000-0000-0000-0000-000000000161')<>1 then
    raise exception 'Rejected switch changed state, timer or receipt'; end if;

  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000163','transition',
    d||jsonb_build_object('confirmed_switch_from_id','30000000-0000-0000-0000-000000000199'),e);
  if r->>'reason'<>'wip_changed' then raise exception 'Stale confirmation accepted: %',r; end if;
  d:=d||jsonb_build_object('confirmed_switch_from_id',a);
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000164','transition',d,e);
  if r->>'status'<>'applied' then raise exception 'Confirmed switch failed: %',r; end if;
  if (select status from public.activities where id=a)<>'todo'
    or (select status from public.activities where id=b)<>'in_progress'
    or (select count(*) from public.time_sessions where ended_at is null and owner_id='00000000-0000-0000-0000-000000000161')<>1
    or (select ended_at from public.time_sessions where id=session_a) is null then
    raise exception 'Confirmed switch violated WIP or timer'; end if;
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000164','transition',d,e);
  if r->>'status'<>'applied' or (select count(*) from public.time_sessions where owner_id='00000000-0000-0000-0000-000000000161')<>2 then
    raise exception 'Receipt retry duplicated a session'; end if;
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000165','transition',
    jsonb_build_object('activity_id',a,'status','in_progress','at',clock_timestamp()+interval '2 seconds',
      'new_session_id','50000000-0000-0000-0000-000000000163','confirmed_switch_from_id',a),
    jsonb_build_object('target_version',(select sync_version from public.activities where id=a),
      'current_id',b,'current_session_id','50000000-0000-0000-0000-000000000162','sprint_id',sid,
      'active_sprint_id',sid,'active_sprint_version',(select sync_version from public.sprints where id=sid)));
  if r->>'reason'<>'wip_changed' then raise exception 'Changed WIP was not rejected'; end if;
end $$;
reset role;
