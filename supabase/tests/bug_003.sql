-- Three remote sessions: first and last partly overlap the local session;
-- the middle remote session is completely enclosed by it.
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000081');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000081');
insert into public.activities(id,owner_id,title,type,rank,estimate_minutes) values
  ('30000000-0000-0000-0000-000000000081','00000000-0000-0000-0000-000000000081','Remote A','task',0,60),
  ('30000000-0000-0000-0000-000000000082','00000000-0000-0000-0000-000000000081','Remote B','task',1024,60),
  ('30000000-0000-0000-0000-000000000083','00000000-0000-0000-0000-000000000081','Remote C','task',2048,60),
  ('30000000-0000-0000-0000-000000000084','00000000-0000-0000-0000-000000000081','Local','task',3072,60);
insert into public.time_sessions(id,owner_id,activity_id,started_at,ended_at) values
  ('50000000-0000-0000-0000-000000000081','00000000-0000-0000-0000-000000000081',
    '30000000-0000-0000-0000-000000000081','2026-03-02T10:00:00Z','2026-03-02T10:30:00Z'),
  ('50000000-0000-0000-0000-000000000082','00000000-0000-0000-0000-000000000081',
    '30000000-0000-0000-0000-000000000082','2026-03-02T10:40:00Z','2026-03-02T11:00:00Z'),
  ('50000000-0000-0000-0000-000000000083','00000000-0000-0000-0000-000000000081',
    '30000000-0000-0000-0000-000000000083','2026-03-02T11:10:00Z','2026-03-02T11:30:00Z');
insert into public.time_sessions(id,owner_id,activity_id,started_at,ended_at) values
  ('50000000-0000-0000-0000-000000000090','00000000-0000-0000-0000-000000000081',
    '30000000-0000-0000-0000-000000000081','2026-03-02T10:35:00Z','2026-03-02T10:35:00Z');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000081',false);
do $$ declare
  v_original jsonb; v_data jsonb; v_expected jsonb; v_result jsonb;
begin
  select jsonb_agg(to_jsonb(ts) order by started_at,id) into v_original
    from public.time_sessions ts where owner_id=auth.uid() and ended_at>started_at;
  v_data := jsonb_build_object('local_session',jsonb_build_object(
    'id','50000000-0000-0000-0000-000000000084','owner_id',auth.uid(),
    'activity_id','30000000-0000-0000-0000-000000000084','sprint_id',null,
    'started_at','2026-03-02T10:15:00Z','ended_at','2026-03-02T11:20:00Z'),
    'choices',jsonb_build_array(
      jsonb_build_object('remote_session_id','50000000-0000-0000-0000-000000000081','allocation','remote'),
      jsonb_build_object('remote_session_id','50000000-0000-0000-0000-000000000082',
        'allocation','split_remote_first','cut_at','2026-03-02T10:50:00Z'),
      jsonb_build_object('remote_session_id','50000000-0000-0000-0000-000000000083','allocation','local')),
    'keep_activity_id',null,'stop_status','done');
  v_expected := jsonb_build_object('remote_sessions',v_original,'current_id',null);
  v_result := public.reconcile_offline_sessions('40000000-0000-0000-0000-000000000081',v_data,v_expected);
  if v_result->>'status' <> 'applied' then raise exception 'Three-session reconciliation failed: %',v_result; end if;
  if (select sum(extract(epoch from ended_at-started_at)) from public.time_sessions where owner_id=auth.uid()) <> 5400 then
    raise exception 'Three-session union double counted or lost time';
  end if;
  if (select sum(extract(epoch from ended_at-started_at)) from public.time_sessions
    where activity_id='30000000-0000-0000-0000-000000000082') <> 600 or
    (select sum(extract(epoch from ended_at-started_at)) from public.time_sessions
    where activity_id='30000000-0000-0000-0000-000000000084') <> 2400 then
    raise exception 'Split or non-overlapping allocation is incorrect';
  end if;
  if exists (select 1 from public.time_sessions a join public.time_sessions b on a.id<b.id and a.owner_id=b.owner_id
    where a.owner_id=auth.uid() and tstzrange(a.started_at,a.ended_at,'[)') && tstzrange(b.started_at,b.ended_at,'[)')) then
    raise exception 'Three-session result overlaps';
  end if;
  if (select count(*) from public.sync_resolution_audit where owner_id=auth.uid()
    and conflict_kind='session_overlap_many' and jsonb_array_length(original_remote)=3) <> 1 then
    raise exception 'Originals or resolution audit missing';
  end if;
  if not exists (select 1 from public.time_sessions where id='50000000-0000-0000-0000-000000000090') then
    raise exception 'Zero-duration independent session was removed';
  end if;
  if (select status from public.activities where id='30000000-0000-0000-0000-000000000084') <> 'done' then
    raise exception 'Local terminal state lost';
  end if;
  if public.reconcile_offline_sessions('40000000-0000-0000-0000-000000000081',v_data,v_expected) <> v_result or
    (select count(*) from public.sync_receipts where owner_id=auth.uid()) <> 1 then
    raise exception 'Multi-session retry is not idempotent';
  end if;
  v_data := jsonb_set(v_data,'{choices,0,allocation}','"local"'::jsonb);
  begin
    perform public.reconcile_offline_sessions('40000000-0000-0000-0000-000000000081',v_data,v_expected);
    raise exception 'Altered retry accepted';
  exception when others then if sqlerrm='Altered retry accepted' then raise; end if; end;
end $$;
reset role;
rollback;

begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000089');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000089',false);
do $$ begin
  begin
    perform public.reconcile_offline_sessions('40000000-0000-0000-0000-000000000089',
      '{"local_session":{},"choices":[]}'::jsonb,'{"remote_sessions":[]}'::jsonb);
    raise exception 'Unauthorized multi-session reconciliation accepted';
  exception when others then
    if sqlerrm='Unauthorized multi-session reconciliation accepted' then raise; end if;
  end;
end $$;
reset role;
rollback;

-- Open third remote session and open local session: a confirmed WIP choice is
-- required, and the active time continues from the reconciliation instant.
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000085');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000085');
insert into public.activities(id,owner_id,title,type,rank,estimate_minutes,status) values
  ('30000000-0000-0000-0000-000000000085','00000000-0000-0000-0000-000000000085','Remote A','task',0,60,'todo'),
  ('30000000-0000-0000-0000-000000000086','00000000-0000-0000-0000-000000000085','Remote B','task',1024,60,'todo'),
  ('30000000-0000-0000-0000-000000000087','00000000-0000-0000-0000-000000000085','Remote live','task',2048,60,'in_progress'),
  ('30000000-0000-0000-0000-000000000088','00000000-0000-0000-0000-000000000085','Local live','task',3072,60,'todo');
insert into public.time_sessions(id,owner_id,activity_id,started_at,ended_at) values
  ('50000000-0000-0000-0000-000000000085','00000000-0000-0000-0000-000000000085',
    '30000000-0000-0000-0000-000000000085',clock_timestamp()-interval '90 minutes',clock_timestamp()-interval '70 minutes'),
  ('50000000-0000-0000-0000-000000000086','00000000-0000-0000-0000-000000000085',
    '30000000-0000-0000-0000-000000000086',clock_timestamp()-interval '60 minutes',clock_timestamp()-interval '50 minutes');
insert into public.time_sessions(id,owner_id,activity_id,started_at) values
  ('50000000-0000-0000-0000-000000000087','00000000-0000-0000-0000-000000000085',
    '30000000-0000-0000-0000-000000000087',clock_timestamp()-interval '40 minutes');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000085',false);
do $$ declare v_original jsonb; v_data jsonb; v_expected jsonb; v_result jsonb; begin
  select jsonb_agg(to_jsonb(ts) order by started_at,id) into v_original
    from public.time_sessions ts where owner_id=auth.uid();
  v_data := jsonb_build_object('local_session',jsonb_build_object(
    'id','50000000-0000-0000-0000-000000000088','owner_id',auth.uid(),
    'activity_id','30000000-0000-0000-0000-000000000088','sprint_id',null,
    'started_at',clock_timestamp()-interval '80 minutes','ended_at',null),
    'choices',jsonb_build_array(
      jsonb_build_object('remote_session_id','50000000-0000-0000-0000-000000000085','allocation','local'),
      jsonb_build_object('remote_session_id','50000000-0000-0000-0000-000000000086','allocation','remote'),
      jsonb_build_object('remote_session_id','50000000-0000-0000-0000-000000000087','allocation','local')),
    'keep_activity_id','30000000-0000-0000-0000-000000000088');
  v_expected := jsonb_build_object('remote_sessions',v_original,
    'current_id','30000000-0000-0000-0000-000000000087');
  v_result := public.reconcile_offline_sessions('40000000-0000-0000-0000-000000000086',
    v_data - 'keep_activity_id',v_expected);
  if v_result->>'reason' <> 'choose_active_activity' then
    raise exception 'Open multi-session resolution skipped WIP choice: %',v_result;
  end if;
  if (select count(*) from public.sync_receipts where owner_id=auth.uid()) <> 0 then
    raise exception 'Unconfirmed WIP choice wrote a receipt';
  end if;
  v_result := public.reconcile_offline_sessions('40000000-0000-0000-0000-000000000085',v_data,v_expected);
  if v_result->>'status' <> 'applied' then raise exception 'Open multi-session resolution failed: %',v_result; end if;
  if (select count(*) from public.time_sessions where owner_id=auth.uid() and ended_at is null) <> 1 or
    (select count(*) from public.activities where owner_id=auth.uid() and status='in_progress') <> 1 or
    (select status from public.activities where id='30000000-0000-0000-0000-000000000088') <> 'in_progress' then
    raise exception 'Multi-session WIP 1 violated';
  end if;
  if exists (select 1 from public.time_sessions a join public.time_sessions b on a.id<b.id and a.owner_id=b.owner_id
    where a.owner_id=auth.uid() and tstzrange(a.started_at,coalesce(a.ended_at,'infinity'::timestamptz),'[)') &&
      tstzrange(b.started_at,coalesce(b.ended_at,'infinity'::timestamptz),'[)')) then
    raise exception 'Open multi-session result overlaps';
  end if;
end $$;
reset role;
rollback;
