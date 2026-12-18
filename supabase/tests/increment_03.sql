-- Run only on a disposable PostgreSQL 16 database after migration 00004.
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000061'),('00000000-0000-0000-0000-000000000062'),('00000000-0000-0000-0000-000000000063'),('00000000-0000-0000-0000-000000000064');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000061'),('00000000-0000-0000-0000-000000000063'),('00000000-0000-0000-0000-000000000064');
insert into public.activities(id,owner_id,title,type,rank,estimate_points,estimate_minutes) values
  ('30000000-0000-0000-0000-000000000063','00000000-0000-0000-0000-000000000063','Remote','story',0,2,null),
  ('30000000-0000-0000-0000-000000000064','00000000-0000-0000-0000-000000000063','Local','task',0,null,60);
insert into public.time_sessions(id,owner_id,activity_id,started_at,ended_at) values
  ('50000000-0000-0000-0000-000000000063','00000000-0000-0000-0000-000000000063',
    '30000000-0000-0000-0000-000000000063','2026-03-02T10:00:00Z','2026-03-02T10:30:00Z');
insert into public.activities(id,owner_id,title,type,rank,status,estimate_points,estimate_minutes) values
  ('30000000-0000-0000-0000-000000000065','00000000-0000-0000-0000-000000000064','Remote live','story',0,'in_progress',2,null),
  ('30000000-0000-0000-0000-000000000066','00000000-0000-0000-0000-000000000064','Local live','task',0,'todo',null,60);
insert into public.time_sessions(id,owner_id,activity_id,started_at) values
  ('50000000-0000-0000-0000-000000000065','00000000-0000-0000-0000-000000000064',
    '30000000-0000-0000-0000-000000000065',clock_timestamp()-interval '1 hour');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000061',false);
do $$ declare result jsonb; begin
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000061','activity_create',
    '{"id":"30000000-0000-0000-0000-000000000061","fields":{"title":"Offline","type":"story","priority":"high","estimate_points":5}}');
  if result->>'status' <> 'applied' then raise exception 'Offline create failed'; end if;
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000061','activity_create',
    '{"id":"30000000-0000-0000-0000-000000000061","fields":{"title":"Offline","type":"story","priority":"high","estimate_points":5}}');
  if result->>'status' <> 'applied' or (select count(*) from public.activities where owner_id=auth.uid()) <> 1 then
    raise exception 'Retry duplicated activity';
  end if;
end $$;
update public.activities set description='Other device' where id='30000000-0000-0000-0000-000000000061';
do $$ declare result jsonb; begin
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000062','activity_update',
    '{"id":"30000000-0000-0000-0000-000000000061","fields":{"title":"Offline edited"}}',
    '{"fields":{"title":"Offline"}}');
  if result->>'status' <> 'applied' or
    (select title from public.activities where id='30000000-0000-0000-0000-000000000061') <> 'Offline edited' or
    (select description from public.activities where id='30000000-0000-0000-0000-000000000061') <> 'Other device' then
    raise exception 'Disjoint fields did not merge';
  end if;
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000063','activity_update',
    '{"id":"30000000-0000-0000-0000-000000000061","fields":{"title":"My version"}}',
    '{"fields":{"title":"Offline"}}');
  if result->>'reason' <> 'field_conflict' or result->'fields'->'title'->>'remote' <> 'Offline edited' then
    raise exception 'Concurrent same-field edit was not reported';
  end if;
end $$;
do $$ declare result jsonb; begin
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000064','sprint_create',
    '{"id":"20000000-0000-0000-0000-000000000061","fields":{"starts_on":"2026-03-02","ends_on":"2026-03-08","capacity_minutes":480,"capacity_sp":8}}');
  if result->>'status' <> 'applied' then raise exception 'Sprint create failed'; end if;
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000065','sprint_create',
    '{"id":"20000000-0000-0000-0000-000000000062","fields":{"starts_on":"2026-03-09","ends_on":"2026-03-15","capacity_minutes":480,"capacity_sp":8}}');
  if result->>'reason' <> 'active_sprint_exists' then raise exception 'Second active Sprint not reported'; end if;
end $$;
do $$ declare result jsonb; begin
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000067','sprint_create_draft',
    '{"id":"20000000-0000-0000-0000-000000000062","fields":{"starts_on":"2026-03-09","ends_on":"2026-03-15","capacity_minutes":240,"capacity_sp":4},"resolution":{"kind":"active_sprint_exists","local":{"id":"20000000-0000-0000-0000-000000000062"},"remote":{},"choice":{"winner":"remote"}}}');
  if result->>'status' <> 'applied' then raise exception 'Draft creation failed'; end if;
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000068','sprint_add_draft',
    '{"sprint_id":"20000000-0000-0000-0000-000000000062","activity_id":"30000000-0000-0000-0000-000000000061"}',
    jsonb_build_object('sprint_version',1,'activity_version',
      (select sync_version from public.activities where id='30000000-0000-0000-0000-000000000061')));
  if result->>'status' <> 'applied' or
    (select count(*) from public.sprint_activities where sprint_id='20000000-0000-0000-0000-000000000062') <> 1 or
    (select sync_version from public.sprints where id='20000000-0000-0000-0000-000000000062') <> 2 then
    raise exception 'Draft planning not preserved';
  end if;
  begin
    perform public.close_sprint('20000000-0000-0000-0000-000000000062');
    raise exception 'Old close RPC accepted a Draft';
  exception when others then
    if sqlerrm='Old close RPC accepted a Draft' then raise; end if;
  end;
  begin
    perform public.add_sprint_activity('20000000-0000-0000-0000-000000000062',
      '30000000-0000-0000-0000-000000000061');
    raise exception 'Old add RPC accepted a Draft';
  exception when others then
    if sqlerrm='Old add RPC accepted a Draft' then raise; end if;
  end;
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000080','activity_update',
    '{"id":"30000000-0000-0000-0000-000000000061","fields":{"estimate_points":null}}',
    jsonb_build_object('fields',jsonb_build_object('estimate_points',5)));
  if result->>'reason' <> 'planned_estimate_required' then
    raise exception 'Sync removed estimate from planned Draft activity: %', result;
  end if;
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000069','sprint_activate_draft',
    '{"id":"20000000-0000-0000-0000-000000000062"}','{"version":2}');
  if result->>'reason' <> 'draft_activation_blocked' then raise exception 'Two active Sprints allowed'; end if;
  if (select count(*) from public.sync_resolution_audit where owner_id=auth.uid()) <> 1 then raise exception 'Resolution audit missing'; end if;
end $$;
select public.close_sprint('20000000-0000-0000-0000-000000000061');
do $$ declare result jsonb; begin
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000070','sprint_activate_draft',
    '{"id":"20000000-0000-0000-0000-000000000062"}','{"version":2}');
  if result->>'status' <> 'applied' or
    (select count(*) from public.sprints where owner_id=auth.uid() and lifecycle_state='active') <> 1 then
    raise exception 'Draft activation failed';
  end if;
end $$;
do $$ declare result jsonb; v_start timestamptz := clock_timestamp()-interval '30 seconds';
  v_end timestamptz := clock_timestamp(); v_version bigint; begin
  select sync_version into v_version from public.activities where id='30000000-0000-0000-0000-000000000061';
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000071','transition',
    jsonb_build_object('activity_id','30000000-0000-0000-0000-000000000061','status','in_progress',
      'at',v_start,'new_session_id','50000000-0000-0000-0000-000000000061'),
    jsonb_build_object('target_version',v_version,'current_id',null,'current_session_id',null,
      'sprint_id','20000000-0000-0000-0000-000000000062'));
  if result->>'status' <> 'applied' then raise exception 'Offline timer start failed: %',result; end if;
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000072','transition',
    jsonb_build_object('activity_id','30000000-0000-0000-0000-000000000061','status','todo','at',v_end),
    jsonb_build_object('target_version',v_version+1,'current_id','30000000-0000-0000-0000-000000000061',
      'current_session_id','50000000-0000-0000-0000-000000000061','sprint_id','20000000-0000-0000-0000-000000000062'));
  if result->>'status' <> 'applied' or
    (select ended_at from public.time_sessions where id='50000000-0000-0000-0000-000000000061') <> v_end then
    raise exception 'Offline timer end did not preserve timestamp';
  end if;
end $$;
do $$ declare result jsonb; v_version bigint; v_activities jsonb; v_sessions jsonb; begin
  select sync_version into v_version from public.sprints where id='20000000-0000-0000-0000-000000000062';
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000075','sprint_close',
    jsonb_build_object('id','20000000-0000-0000-0000-000000000062','at',clock_timestamp()),
    jsonb_build_object('version',v_version-1));
  if result->>'reason' <> 'sprint_changed' then raise exception 'Stale Sprint close was accepted'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',sa.activity_id,'version',a.sync_version)
    order by sa.activity_id),'[]'::jsonb) into v_activities
    from public.sprint_activities sa join public.activities a on a.id=sa.activity_id
    where sa.sprint_id='20000000-0000-0000-0000-000000000062';
  select coalesce(jsonb_agg(jsonb_build_object('id',id,
    'started_ms',floor(extract(epoch from started_at)*1000)::bigint,
    'ended_ms',case when ended_at is null then null else floor(extract(epoch from ended_at)*1000)::bigint end)
    order by id),'[]'::jsonb) into v_sessions from public.time_sessions
    where sprint_id='20000000-0000-0000-0000-000000000062';
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000076','sprint_close',
    jsonb_build_object('id','20000000-0000-0000-0000-000000000062','at',clock_timestamp()),
    jsonb_build_object('version',v_version,'activities',v_activities,'sessions',v_sessions));
  if result->>'status' <> 'applied' or
    (select lifecycle_state from public.sprints where id='20000000-0000-0000-0000-000000000062') <> 'closed' or
    (select (closed_metrics->>'actual_seconds')::numeric from public.sprints where id='20000000-0000-0000-0000-000000000062') <= 0 then
    raise exception 'Offline Sprint close failed: %',result;
  end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000063',false);
do $$ declare result jsonb; original jsonb; begin
  select to_jsonb(ts) into original from public.time_sessions ts where id='50000000-0000-0000-0000-000000000063';
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000073','session_reconcile',
    jsonb_build_object('remote_session_id','50000000-0000-0000-0000-000000000063',
      'local_session',jsonb_build_object('id','50000000-0000-0000-0000-000000000064',
        'owner_id',auth.uid(),'activity_id','30000000-0000-0000-0000-000000000064',
        'sprint_id',null,'started_at','2026-03-02T10:10:00Z','ended_at','2026-03-02T10:40:00Z'),
      'allocation','split_remote_first','cut_at','2026-03-02T10:20:00Z','keep_activity_id',null),
    jsonb_build_object('remote_session',original,'current_id',null));
  if result->>'status' <> 'applied' then raise exception 'Time reconciliation failed: %',result; end if;
  if (select sum(extract(epoch from ended_at-started_at)) from public.time_sessions where owner_id=auth.uid()) <> 2400 then
    raise exception 'Overlapping time double counted';
  end if;
  if exists (select 1 from public.time_sessions a join public.time_sessions b on a.id<b.id and a.owner_id=b.owner_id
    where a.owner_id=auth.uid() and tstzrange(a.started_at,a.ended_at,'[)') && tstzrange(b.started_at,b.ended_at,'[)')) then
    raise exception 'Reconciled sessions still overlap';
  end if;
  if (select count(*) from public.sync_resolution_audit where owner_id=auth.uid() and conflict_kind='session_overlap') <> 1 then
    raise exception 'Original sessions not audited';
  end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000064',false);
do $$ declare result jsonb; original jsonb; begin
  select to_jsonb(ts) into original from public.time_sessions ts where id='50000000-0000-0000-0000-000000000065';
  result := public.apply_offline_operation('40000000-0000-0000-0000-000000000074','session_reconcile',
    jsonb_build_object('remote_session_id','50000000-0000-0000-0000-000000000065',
      'local_session',jsonb_build_object('id','50000000-0000-0000-0000-000000000066',
        'owner_id',auth.uid(),'activity_id','30000000-0000-0000-0000-000000000066',
        'sprint_id',null,'started_at',clock_timestamp()-interval '30 minutes','ended_at',null),
      'allocation','remote','keep_activity_id','30000000-0000-0000-0000-000000000066'),
    jsonb_build_object('remote_session',original,'current_id','30000000-0000-0000-0000-000000000065'));
  if result->>'status' <> 'applied' then raise exception 'Open-session reconciliation failed: %',result; end if;
  if (select count(*) from public.time_sessions where owner_id=auth.uid() and ended_at is null) <> 1 or
    (select status from public.activities where id='30000000-0000-0000-0000-000000000066') <> 'in_progress' or
    (select status from public.activities where id='30000000-0000-0000-0000-000000000065') <> 'todo' then
    raise exception 'WIP not resolved atomically';
  end if;
  if exists (select 1 from public.time_sessions a join public.time_sessions b on a.id<b.id and a.owner_id=b.owner_id
    where a.owner_id=auth.uid() and tstzrange(a.started_at,coalesce(a.ended_at,'infinity'::timestamptz),'[)')
      && tstzrange(b.started_at,coalesce(b.ended_at,'infinity'::timestamptz),'[)')) then
    raise exception 'Open-session reconciliation left overlap';
  end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000062',false);
do $$ begin
  if (select count(*) from public.sync_receipts) <> 0 or
    (select count(*) from public.sync_resolution_audit) <> 0 then
    raise exception 'Sync audit exposed to unauthorized account';
  end if;
  begin
    perform public.apply_offline_operation('40000000-0000-0000-0000-000000000066','activity_create',
      '{"id":"30000000-0000-0000-0000-000000000062","fields":{"title":"Denied","type":"story"}}');
    raise exception 'Unauthorized sync was accepted';
  exception when others then if sqlerrm='Unauthorized sync was accepted' then raise; end if; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000064',false);
do $$ begin
  if (select count(*) from public.sync_receipts where owner_id='00000000-0000-0000-0000-000000000061') <> 0 or
    (select count(*) from public.sync_resolution_audit where owner_id='00000000-0000-0000-0000-000000000061') <> 0 then
    raise exception 'Sync records exposed to another authorized owner';
  end if;
end $$;
reset role;
rollback;
