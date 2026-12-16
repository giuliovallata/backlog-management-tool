-- Disposable PostgreSQL only. Emulates direct PostgREST calls with the
-- authenticated role and the JWT sub claim, independently of the UI.
begin;
insert into auth.users(id) values
  ('00000000-0000-0000-0000-000000000051'),
  ('00000000-0000-0000-0000-000000000052'),
  ('00000000-0000-0000-0000-000000000053');
insert into public.authorized_users(user_id) values
  ('00000000-0000-0000-0000-000000000051'),
  ('00000000-0000-0000-0000-000000000052');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000051',false);
insert into public.activities(id,owner_id,title,type,rank,estimate_points) values
  ('30000000-0000-0000-0000-000000000051',auth.uid(),'Private story A','story',0,5);
insert into public.sprints(id,owner_id,starts_on,ends_on,capacity_minutes,capacity_sp) values
  ('20000000-0000-0000-0000-000000000051',auth.uid(),'2026-03-02','2026-03-08',480,10);
select public.add_sprint_activity('20000000-0000-0000-0000-000000000051','30000000-0000-0000-0000-000000000051');
do $$ begin
  if (select estimate_points from public.activities where id='30000000-0000-0000-0000-000000000051') <> 5 or
     (select sum(a.estimate_points) from public.sprint_activities sa join public.activities a on a.id=sa.activity_id
      where sa.sprint_id='20000000-0000-0000-0000-000000000051' and a.type='story') <> 5 then
    raise exception 'Planning changed the 5 SP estimate';
  end if;
end $$;
update public.sprints set capacity_minutes=600 where id='20000000-0000-0000-0000-000000000051';
do $$ begin
  if (select estimate_points from public.activities where id='30000000-0000-0000-0000-000000000051') <> 5 then
    raise exception 'Hourly capacity changed Story Points';
  end if;
end $$;
update public.sprints set capacity_minutes=480 where id='20000000-0000-0000-0000-000000000051';
select public.transition_activity('30000000-0000-0000-0000-000000000051','in_progress');
insert into public.activities(id,owner_id,title,type,rank,estimate_points) values
  ('30000000-0000-0000-0000-000000000054',auth.uid(),'Next story','story',0,2);
do $$ declare result jsonb; begin
  result := public.transition_activity('30000000-0000-0000-0000-000000000054','in_progress');
  if result->>'requires_confirmation' <> 'true' then raise exception 'Switch confirmation missing'; end if;
  begin
    perform public.transition_activity('30000000-0000-0000-0000-000000000054','in_progress',true,'30000000-0000-0000-0000-000000000052');
    raise exception 'Stale switch succeeded';
  exception when others then if sqlerrm = 'Stale switch succeeded' then raise; end if; end;
  if (select status from public.activities where id='30000000-0000-0000-0000-000000000051') <> 'in_progress' or
     (select status from public.activities where id='30000000-0000-0000-0000-000000000054') <> 'todo' or
     (select count(*) from public.time_sessions where owner_id=auth.uid() and ended_at is null) <> 1 then
    raise exception 'Rejected switch changed status or session';
  end if;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000052',false);
insert into public.activities(id,owner_id,title,type,rank,estimate_points) values
  ('30000000-0000-0000-0000-000000000052',auth.uid(),'Private story B','story',0,2);
insert into public.sprints(id,owner_id,starts_on,ends_on,capacity_minutes,capacity_sp) values
  ('20000000-0000-0000-0000-000000000052',auth.uid(),'2026-03-02','2026-03-08',240,4);
do $$ begin
  if (select count(*) from public.activities) <> 1 or
     (select count(*) from public.sprints) <> 1 or
     (select count(*) from public.sprint_activities) <> 0 or
     (select count(*) from public.time_sessions) <> 0 then
    raise exception 'Authorized account can read another owner';
  end if;
  if has_table_privilege('authenticated','public.authorized_users','SELECT') or
     has_table_privilege('authenticated','public.authorized_users','INSERT') or
     has_table_privilege('authenticated','public.time_sessions','INSERT') or
     has_table_privilege('authenticated','public.sprint_activities','INSERT') then
    raise exception 'Direct privilege exceeds allowed API';
  end if;
  if (select count(*) from pg_class where oid in ('public.activities'::regclass,
      'public.authorized_users'::regclass,'public.sprints'::regclass,
      'public.sprint_activities'::regclass,'public.time_sessions'::regclass) and relrowsecurity) <> 5 then
    raise exception 'RLS missing on an application table';
  end if;
  update public.activities set title='Stolen' where id='30000000-0000-0000-0000-000000000051';
  if found then raise exception 'Cross-owner activity update succeeded'; end if;
  update public.sprints set capacity_minutes=1 where id='20000000-0000-0000-0000-000000000051';
  if found then raise exception 'Cross-owner Sprint update succeeded'; end if;
  begin
    insert into public.activities(owner_id,title,type,rank) values
      ('00000000-0000-0000-0000-000000000051','Injected','story',0);
    raise exception 'Cross-owner insert succeeded';
  exception when others then
    if sqlerrm = 'Cross-owner insert succeeded' then raise; end if;
  end;
  begin
    perform public.add_sprint_activity('20000000-0000-0000-0000-000000000051','30000000-0000-0000-0000-000000000051');
    raise exception 'Cross-owner planning succeeded';
  exception when others then if sqlerrm = 'Cross-owner planning succeeded' then raise; end if; end;
  begin
    perform public.remove_sprint_activity('20000000-0000-0000-0000-000000000051','30000000-0000-0000-0000-000000000051');
    raise exception 'Cross-owner removal succeeded';
  exception when others then if sqlerrm = 'Cross-owner removal succeeded' then raise; end if; end;
  begin
    perform public.transition_activity('30000000-0000-0000-0000-000000000051','done');
    raise exception 'Cross-owner transition succeeded';
  exception when others then if sqlerrm = 'Cross-owner transition succeeded' then raise; end if; end;
  begin
    perform public.archive_activity('30000000-0000-0000-0000-000000000051');
    raise exception 'Cross-owner archive succeeded';
  exception when others then if sqlerrm = 'Cross-owner archive succeeded' then raise; end if; end;
  begin
    perform public.close_sprint('20000000-0000-0000-0000-000000000051',true);
    raise exception 'Cross-owner close succeeded';
  exception when others then if sqlerrm = 'Cross-owner close succeeded' then raise; end if; end;
  begin
    perform public.regularize_legacy_wip('30000000-0000-0000-0000-000000000051');
    raise exception 'Cross-owner regularization succeeded';
  exception when others then if sqlerrm = 'Cross-owner regularization succeeded' then raise; end if; end;
  begin
    perform public.reorder_activities('none',array['30000000-0000-0000-0000-000000000051'::uuid]);
    raise exception 'Cross-owner reordering succeeded';
  exception when others then if sqlerrm = 'Cross-owner reordering succeeded' then raise; end if; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000053',false);
do $$ declare rpc text; begin
  if public.is_authorized() then raise exception 'Unlisted account was authorized'; end if;
  if (select count(*) from public.activities) <> 0 or
     (select count(*) from public.sprints) <> 0 or
     (select count(*) from public.sprint_activities) <> 0 or
     (select count(*) from public.time_sessions) <> 0 then
    raise exception 'Unlisted account can read application data';
  end if;
  update public.activities set title='Stolen';
  if found then raise exception 'Unlisted account updated an activity'; end if;
  update public.sprints set capacity_minutes=1;
  if found then raise exception 'Unlisted account updated a Sprint'; end if;
  begin
    insert into public.activities(owner_id,title,type,rank) values (auth.uid(),'Injected','story',0);
    raise exception 'Unlisted account inserted activity';
  exception when others then if sqlerrm = 'Unlisted account inserted activity' then raise; end if; end;
  begin
    insert into public.sprints(owner_id,starts_on,ends_on,capacity_minutes,capacity_sp)
      values (auth.uid(),'2026-03-02','2026-03-08',1,1);
    raise exception 'Unlisted account inserted Sprint';
  exception when others then if sqlerrm = 'Unlisted account inserted Sprint' then raise; end if; end;
  foreach rpc in array array[
    'select public.add_sprint_activity(''20000000-0000-0000-0000-000000000051'',''30000000-0000-0000-0000-000000000051'')',
    'select public.remove_sprint_activity(''20000000-0000-0000-0000-000000000051'',''30000000-0000-0000-0000-000000000051'')',
    'select public.transition_activity(''30000000-0000-0000-0000-000000000051'',''done'')',
    'select public.regularize_legacy_wip(null)',
    'select public.archive_activity(''30000000-0000-0000-0000-000000000051'')',
    'select public.close_sprint(''20000000-0000-0000-0000-000000000051'',true)',
    'select public.reorder_activities(''none'',array[]::uuid[])'
  ] loop
    begin
      execute rpc;
      raise exception 'Unlisted account invoked RPC: %', rpc;
    exception when others then
      if sqlerrm like 'Unlisted account invoked RPC:%' then raise; end if;
    end;
  end loop;
end $$;
select set_config('request.jwt.claim.sub','',false);
do $$ begin
  if public.is_authorized() then raise exception 'Missing JWT was authorized'; end if;
  begin
    perform public.transition_activity('30000000-0000-0000-0000-000000000051','done');
    raise exception 'Missing JWT invoked RPC';
  exception when others then if sqlerrm = 'Missing JWT invoked RPC' then raise; end if; end;
end $$;
reset role;
do $$ declare rpc text; begin
  foreach rpc in array array[
    'public.is_authorized()',
    'public.add_sprint_activity(uuid,uuid)',
    'public.remove_sprint_activity(uuid,uuid)',
    'public.transition_activity(uuid,text,boolean,uuid)',
    'public.regularize_legacy_wip(uuid)',
    'public.archive_activity(uuid)',
    'public.close_sprint(uuid,boolean)',
    'public.reorder_activities(text,uuid[])'
  ] loop
    if has_function_privilege('anon',rpc,'EXECUTE') then
      raise exception 'Anonymous RPC execution allowed: %', rpc;
    end if;
  end loop;
  if (select title from public.activities where id='30000000-0000-0000-0000-000000000051') <> 'Private story A' or
     (select capacity_minutes from public.sprints where id='20000000-0000-0000-0000-000000000051') <> 480 or
     (select count(*) from public.time_sessions where owner_id='00000000-0000-0000-0000-000000000051' and ended_at is null) <> 1 then
    raise exception 'Denied operation mutated owner data';
  end if;
  begin
    insert into public.sprints(owner_id,starts_on,ends_on,capacity_minutes,capacity_sp)
      values ('00000000-0000-0000-0000-000000000051','2026-03-09','2026-03-15',1,1);
    raise exception 'Two active Sprints allowed';
  exception when unique_violation then null; end;
  begin
    insert into public.activities(owner_id,title,type,rank,status,estimate_points)
      values ('00000000-0000-0000-0000-000000000051','Second WIP','story',0,'in_progress',1);
    raise exception 'Two current WIP activities allowed';
  exception when unique_violation then null; end;
  begin
    insert into public.time_sessions(owner_id,activity_id,started_at)
      values ('00000000-0000-0000-0000-000000000051','30000000-0000-0000-0000-000000000051',clock_timestamp());
    raise exception 'Two open sessions allowed';
  exception when unique_violation then null; end;
end $$;
rollback;
