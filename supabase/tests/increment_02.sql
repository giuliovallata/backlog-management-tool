-- Local integration test. Run on a disposable PostgreSQL database with the
-- test auth.uid() stub and all three migrations applied. Never run on production.
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000011'), ('00000000-0000-0000-0000-000000000012');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000011');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000011',false);
do $$ begin
  if has_table_privilege('authenticated','public.activities','DELETE') then raise exception 'Direct activity deletion remains available'; end if;
  if not (select relrowsecurity from pg_class where oid='public.activities'::regclass) then raise exception 'Activity RLS disabled'; end if;
end $$;

insert into public.sprints(id,owner_id,starts_on,ends_on,capacity_minutes,capacity_sp) values
  ('20000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000011','2026-01-05','2026-01-11',480,5);
do $$ begin
  begin
    insert into public.sprints(owner_id,starts_on,ends_on,capacity_minutes,capacity_sp) values
      ('00000000-0000-0000-0000-000000000011','2026-01-12','2026-01-18',480,5);
    raise exception 'Second active Sprint was allowed';
  exception when unique_violation then null;
  end;
end $$;

insert into public.activities(id,owner_id,title,type,priority,rank,estimate_points,estimate_minutes,parent_id) values
  ('30000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000011','Story originale','story','high',0,3,null,null),
  ('30000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000011','Subtask','subtask','medium',0,null,30,'30000000-0000-0000-0000-000000000011'),
  ('30000000-0000-0000-0000-000000000013','00000000-0000-0000-0000-000000000011','Task indipendente','task','high',0,null,60,null);

do $$ begin
  begin
    perform public.add_sprint_activity('20000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000012');
    raise exception 'Orphan Subtask was planned';
  exception when raise_exception then
    if sqlerrm = 'Orphan Subtask was planned' then raise; end if;
  end;
end $$;
select public.add_sprint_activity('20000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000011');
select public.add_sprint_activity('20000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000012');
select public.add_sprint_activity('20000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000013');
do $$ begin
  begin
    perform public.remove_sprint_activity('20000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000011');
    raise exception 'Story with planned Subtask was removed';
  exception when raise_exception then
    if sqlerrm = 'Story with planned Subtask was removed' then raise; end if;
  end;
  if (select count(*) from public.sprint_activities) <> 3 then raise exception 'Planning count mismatch'; end if;
end $$;

do $$ declare result jsonb; begin
  result := public.transition_activity('30000000-0000-0000-0000-000000000011','in_progress');
  if result->>'changed' <> 'true' then raise exception 'Story did not start'; end if;
  result := public.transition_activity('30000000-0000-0000-0000-000000000013','in_progress');
  if result->>'requires_confirmation' <> 'true' then raise exception 'WIP confirmation missing'; end if;
  if (select count(*) from public.time_sessions where ended_at is null) <> 1 then raise exception 'Unexpected open sessions'; end if;
  result := public.transition_activity('30000000-0000-0000-0000-000000000013','in_progress',true,'30000000-0000-0000-0000-000000000011');
  if result->>'changed' <> 'true' then raise exception 'Switch failed'; end if;
  if (select status from public.activities where id='30000000-0000-0000-0000-000000000011') <> 'todo' then raise exception 'Previous activity not stopped'; end if;
  if (select count(*) from public.time_sessions where ended_at is null) <> 1 then raise exception 'Overlapping open sessions'; end if;
  if (select count(*) from public.time_sessions where ended_at is not null) <> 1 then raise exception 'Closed session missing'; end if;
end $$;
do $$ begin
  begin
    update public.activities set status='in_progress' where id='30000000-0000-0000-0000-000000000011';
    raise exception 'Direct status change was allowed';
  exception when raise_exception then
    if sqlerrm = 'Direct status change was allowed' then raise; end if;
  end;
end $$;
select public.transition_activity('30000000-0000-0000-0000-000000000011','done');
do $$ declare result jsonb; begin
  result := public.close_sprint('20000000-0000-0000-0000-000000000011');
  if result->>'requires_confirmation' <> 'true' then raise exception 'Timer close confirmation missing'; end if;
  result := public.close_sprint('20000000-0000-0000-0000-000000000011',true);
  if result->>'closed' <> 'true' then raise exception 'Sprint did not close'; end if;
  if (select count(*) from public.time_sessions where ended_at is null) <> 0 then raise exception 'Timer left open'; end if;
  if exists (
    select 1 from public.time_sessions a join public.time_sessions b on a.id < b.id and a.owner_id = b.owner_id
    where tstzrange(a.started_at, a.ended_at, '[)') && tstzrange(b.started_at, b.ended_at, '[)')
  ) then raise exception 'Sessions overlap'; end if;
  if (select (closed_metrics->>'planned_sp')::numeric from public.sprints where id='20000000-0000-0000-0000-000000000011') <> 3 then raise exception 'SP double count'; end if;
  if (select (closed_metrics->>'independent_task_estimate_minutes')::integer from public.sprints where id='20000000-0000-0000-0000-000000000011') <> 60 then raise exception 'Subtask hours double counted'; end if;
end $$;
insert into public.sprints(id,owner_id,starts_on,ends_on,capacity_minutes,capacity_sp) values
  ('20000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000011','2026-01-12','2026-01-18',360,4);
do $$ begin
  if (select count(*) from public.sprint_activities where sprint_id='20000000-0000-0000-0000-000000000012') <> 0 then
    raise exception 'Unexpected automatic carryover';
  end if;
end $$;
update public.activities set title='Story modificata' where id='30000000-0000-0000-0000-000000000011';
select public.archive_activity('30000000-0000-0000-0000-000000000012');
select public.archive_activity('30000000-0000-0000-0000-000000000011');
select public.reorder_activities('high',array['30000000-0000-0000-0000-000000000013'::uuid]);
do $$ begin
  if (select closed_snapshot->>'title' from public.sprint_activities where activity_id='30000000-0000-0000-0000-000000000011') <> 'Story originale' then
    raise exception 'History snapshot changed';
  end if;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000012',false);
do $$ begin
  if (select count(*) from public.sprints) <> 0 or (select count(*) from public.sprint_activities) <> 0
    or (select count(*) from public.time_sessions) <> 0 then raise exception 'RLS exposed another account'; end if;
  begin
    perform public.add_sprint_activity('20000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000013');
    raise exception 'Unauthorized planning was allowed';
  exception when raise_exception then
    if sqlerrm = 'Unauthorized planning was allowed' then raise; end if;
  end;
end $$;
reset role;
rollback;
