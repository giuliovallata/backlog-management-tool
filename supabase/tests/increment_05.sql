-- Disposable PostgreSQL only. Strategy RPC, RLS, receipts, audit and automatic metric.
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000101'),('00000000-0000-0000-0000-000000000102'),('00000000-0000-0000-0000-000000000103');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000101'),('00000000-0000-0000-0000-000000000102');
insert into public.activities(id,owner_id,title,type,rank,estimate_points) values
 ('30000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000101','Linked Story','story',0,3);
insert into public.activities(id,owner_id,title,type,parent_id,rank,estimate_minutes) values
 ('30000000-0000-0000-0000-000000000102','00000000-0000-0000-0000-000000000101','Inherited Subtask','subtask','30000000-0000-0000-0000-000000000101',0,60);
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000101',false);
do $$ declare r jsonb; begin
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000101','strategy_create',
    '{"id":"60000000-0000-0000-0000-000000000101","fields":{"kind":"vision","title":"Visione"}}');
  if r->>'status'<>'applied' then raise exception 'Vision failed'; end if;
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000102','strategy_create',
    jsonb_build_object('id','60000000-0000-0000-0000-000000000102','fields',jsonb_build_object('kind','annual','title','Annual','year',extract(year from clock_timestamp())::integer,'parent_id','60000000-0000-0000-0000-000000000101')));
  if r->>'status'<>'applied' then raise exception 'Annual failed'; end if;
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000103','strategy_create',
    jsonb_build_object('id','60000000-0000-0000-0000-000000000103','fields',jsonb_build_object('kind','objective','title','Quarter','year',extract(year from clock_timestamp())::integer,'quarter',extract(quarter from clock_timestamp())::integer,'parent_id','60000000-0000-0000-0000-000000000102')));
  if r->>'status'<>'applied' then raise exception 'Objective failed'; end if;
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000104','strategy_create',
    jsonb_build_object('id','60000000-0000-0000-0000-000000000104','fields',jsonb_build_object('kind','kr','title','Hours','year',extract(year from clock_timestamp())::integer,'quarter',extract(quarter from clock_timestamp())::integer,'parent_id','60000000-0000-0000-0000-000000000103','metric','Hours','unit','h','baseline',0,'target',10,'direction','increase','mode','automatic','auto_metric','hours')));
  if r->>'status'<>'applied' then raise exception 'KR failed'; end if;
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000105','strategy_link_add',
    '{"id":"70000000-0000-0000-0000-000000000101","kr_id":"60000000-0000-0000-0000-000000000104","activity_id":"30000000-0000-0000-0000-000000000101"}');
  if r->>'status'<>'applied' then raise exception 'Link failed'; end if;
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000105','strategy_link_add',
    '{"id":"70000000-0000-0000-0000-000000000101","kr_id":"60000000-0000-0000-0000-000000000104","activity_id":"30000000-0000-0000-0000-000000000101"}');
  if r->>'status'<>'applied' or (select count(*) from public.strategic_links)<>1 then raise exception 'Retry duplicated link'; end if;
  if (select current_value from public.strategic_nodes where id='60000000-0000-0000-0000-000000000104')<>0 then raise exception 'Empty confirmed snapshot is not zero'; end if;
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000113','strategy_value',
    '{"id":"60000000-0000-0000-0000-000000000104","value":9,"origin":"manual"}',
    jsonb_build_object('version',(select sync_version from public.strategic_nodes where id='60000000-0000-0000-0000-000000000104')));
  if r->>'reason'<>'value_unavailable' then raise exception 'Manual write to automatic KR succeeded'; end if;
end $$;
do $$ begin
  begin
    perform public.apply_strategic_operation('40000000-0000-0000-0000-000000000114','strategy_create',
      '{"id":"60000000-0000-0000-0000-000000000114","fields":{"kind":"vision","title":"Second vision"}}');
    raise exception 'Second current vision accepted';
  exception when others then if sqlerrm='Second current vision accepted' then raise; end if; end;
  begin
    perform public.apply_strategic_operation('40000000-0000-0000-0000-000000000115','strategy_create',
      jsonb_build_object('id','60000000-0000-0000-0000-000000000115','fields',jsonb_build_object('kind','kr','parent_id','60000000-0000-0000-0000-000000000103','title','Invalid target',
        'year',extract(year from clock_timestamp())::integer,'quarter',extract(quarter from clock_timestamp())::integer,
        'metric','Count','unit','n','baseline',1,'target',1,'direction','increase','mode','manual')));
    raise exception 'Equal baseline and target accepted';
  exception when others then if sqlerrm='Equal baseline and target accepted' then raise; end if; end;
end $$;
do $$ declare r jsonb; begin
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000106','strategy_archive',
    '{"id":"60000000-0000-0000-0000-000000000102"}','{"version":1}');
  if r->>'status'<>'applied' then raise exception 'Archive unexpectedly applied'; end if;
exception when others then
  if sqlerrm='Archivia prima i discendenti' then null; else raise; end if;
end $$;
do $$ declare r jsonb; begin
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000123','strategy_value',
    '{"id":"60000000-0000-0000-0000-000000000102","value":null,"qualitative":"Valutazione annuale","origin":"manual"}',
    '{"version":1}');
  if r->>'status'<>'applied' then raise exception 'Annual qualitative update failed'; end if;
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000124','strategy_value',
    '{"id":"60000000-0000-0000-0000-000000000102","value":null,"qualitative":"Valutazione annuale","origin":"manual"}',
    '{"version":2}');
  if r->>'status'<>'applied' or (select count(*) from public.strategic_updates where node_id='60000000-0000-0000-0000-000000000102')<>1 then
    raise exception 'No-op annual value duplicated history'; end if;
end $$;
do $$ declare r jsonb; begin
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000109','strategy_update',
    '{"id":"60000000-0000-0000-0000-000000000103","fields":{"description":"Other device"}}',
    '{"version":1,"fields":{"description":""}}');
  if r->>'status'<>'applied' then raise exception 'First strategy update failed'; end if;
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000110','strategy_update',
    '{"id":"60000000-0000-0000-0000-000000000103","fields":{"title":"Merged title"}}',
    '{"version":1,"fields":{"title":"Quarter"}}');
  if r->>'status'<>'applied' or (select description from public.strategic_nodes where id='60000000-0000-0000-0000-000000000103')<>'Other device' then
    raise exception 'Disjoint strategy fields did not merge'; end if;
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000111','strategy_update',
    '{"id":"60000000-0000-0000-0000-000000000103","fields":{"title":"Conflicting title"}}',
    '{"version":1,"fields":{"title":"Quarter"}}');
  if r->>'reason'<>'field_conflict' or r->'fields'->'title'->>'remote'<>'Merged title' then
    raise exception 'Concurrent strategic title not flagged'; end if;
end $$;
do $$ declare v_at timestamptz := clock_timestamp()-interval '2 minutes'; r jsonb; begin
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000112','transition',
    jsonb_build_object('activity_id','30000000-0000-0000-0000-000000000101','status','done','at',v_at),
    '{"target_version":1,"current_id":null,"current_session_id":null,"sprint_id":null}');
  if r->>'status'<>'applied' or (select status_changed_at from public.activities where id='30000000-0000-0000-0000-000000000101')<>v_at then
    raise exception 'Offline Done event time was not preserved'; end if;
  if nullif(current_setting('app.strategy_status_at',true),'') is not null then raise exception 'Transition timestamp leaked into next operation'; end if;
  begin
    update public.activities set status_changed_at=clock_timestamp() where id='30000000-0000-0000-0000-000000000101';
    raise exception 'Direct status timestamp edit succeeded';
  exception when others then if sqlerrm='Direct status timestamp edit succeeded' then raise; end if; end;
end $$;
reset role;
-- Simulates a confirmed, reconciled, closed segment on an inherited Subtask.
insert into public.time_sessions(id,owner_id,activity_id,started_at,ended_at)
values ('50000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000101',
 '30000000-0000-0000-0000-000000000102',clock_timestamp(),clock_timestamp()+interval '30 minutes');
do $$ declare r jsonb; begin
  if (select current_value from public.strategic_nodes where id='60000000-0000-0000-0000-000000000104')<>0.5 then
    raise exception 'Automatic inherited session not counted once'; end if;
  if (select count(*) from public.strategic_updates where node_id='60000000-0000-0000-0000-000000000104' and value=0.5)<>1 then
    raise exception 'Automatic history duplicated: %', (select jsonb_agg(to_jsonb(x)) from public.strategic_updates x); end if;
  if (select count(*) from public.strategic_changes where owner_id='00000000-0000-0000-0000-000000000101')<>6 then
    raise exception 'Strategic creation audit missing'; end if;
end $$;
begin;
insert into public.time_sessions(id,owner_id,activity_id,started_at,ended_at) values
  ('50000000-0000-0000-0000-000000000121','00000000-0000-0000-0000-000000000101',
   '30000000-0000-0000-0000-000000000101',clock_timestamp()+interval '31 minutes',clock_timestamp()+interval '46 minutes');
insert into public.time_sessions(id,owner_id,activity_id,started_at,ended_at) values
  ('50000000-0000-0000-0000-000000000122','00000000-0000-0000-0000-000000000101',
   '30000000-0000-0000-0000-000000000101',clock_timestamp()+interval '46 minutes',clock_timestamp()+interval '61 minutes');
commit;
do $$ begin
  if (select current_value from public.strategic_nodes where id='60000000-0000-0000-0000-000000000104')<>1 or
    (select count(*) from public.strategic_updates where node_id='60000000-0000-0000-0000-000000000104' and value=1)<>1 then
    raise exception 'Deferred recalculation duplicated or lost session time'; end if;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000101',false);
do $$ declare r jsonb; begin
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000117','strategy_create',
    jsonb_build_object('id','60000000-0000-0000-0000-000000000117','fields',jsonb_build_object('kind','kr','title','Completed',
      'year',extract(year from clock_timestamp())::integer,'quarter',extract(quarter from clock_timestamp())::integer,
      'parent_id','60000000-0000-0000-0000-000000000103','metric','Done','unit','items','baseline',0,'target',10,
      'direction','increase','mode','automatic','auto_metric','done_count')));
  if r->>'status'<>'applied' then raise exception 'Done KR creation failed'; end if;
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000118','strategy_link_add',
    '{"id":"70000000-0000-0000-0000-000000000118","kr_id":"60000000-0000-0000-0000-000000000117","activity_id":"30000000-0000-0000-0000-000000000101"}');
  if r->>'status'<>'applied' then raise exception 'Done link failed'; end if;
end $$;
do $$ begin if (select current_value from public.strategic_nodes where id='60000000-0000-0000-0000-000000000117')<>0 then
  raise exception 'Pre-link Done event counted'; end if; end $$;
insert into public.activities(id,owner_id,title,type,rank,estimate_minutes) values
  ('30000000-0000-0000-0000-000000000103',auth.uid(),'Later Task','task',0,30);
do $$ declare r jsonb; begin
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000119','strategy_link_add',
    '{"id":"70000000-0000-0000-0000-000000000119","kr_id":"60000000-0000-0000-0000-000000000117","activity_id":"30000000-0000-0000-0000-000000000103"}');
  if r->>'status'<>'applied' then raise exception 'Done link failed'; end if;
  r:=public.apply_offline_operation('40000000-0000-0000-0000-000000000120','transition',
    jsonb_build_object('activity_id','30000000-0000-0000-0000-000000000103','status','done','at',clock_timestamp()),
    '{"target_version":1,"current_id":null,"current_session_id":null,"sprint_id":null}');
  if r->>'status'<>'applied' then raise exception 'Done transition failed'; end if;
end $$;
do $$ begin if (select current_value from public.strategic_nodes where id='60000000-0000-0000-0000-000000000117')<>1 then
  raise exception 'Post-link Done event not counted'; end if; end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000102',false);
do $$ declare r jsonb; begin
  if (select count(*) from public.strategic_nodes)<>0 or (select count(*) from public.strategic_links)<>0 or
    (select count(*) from public.strategic_updates)<>0 or (select count(*) from public.strategic_changes)<>0 then raise exception 'Cross-owner strategy read'; end if;
  if has_table_privilege('authenticated','public.strategic_nodes','INSERT') or
    has_table_privilege('authenticated','public.strategic_links','UPDATE') or
    has_table_privilege('authenticated','public.strategic_updates','DELETE') or
    has_table_privilege('authenticated','public.strategic_changes','INSERT') then raise exception 'Direct strategy write granted'; end if;
  r:=public.apply_strategic_operation('40000000-0000-0000-0000-000000000107','strategy_value',
    '{"id":"60000000-0000-0000-0000-000000000102","value":5,"origin":"manual"}','{"version":1}');
  if r->>'status'<>'conflict' then raise exception 'Cross-owner value changed'; end if;
  begin
    perform public.apply_strategic_operation('40000000-0000-0000-0000-000000000116','strategy_create',
      jsonb_build_object('id','60000000-0000-0000-0000-000000000116','fields',jsonb_build_object('kind','annual',
        'parent_id','60000000-0000-0000-0000-000000000101','title','Foreign annual','year',extract(year from clock_timestamp())::integer)));
    raise exception 'Cross-owner parent accepted';
  exception when others then if sqlerrm='Cross-owner parent accepted' then raise; end if; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000103',false);
do $$ begin
  begin
    perform public.apply_strategic_operation('40000000-0000-0000-0000-000000000108','strategy_create',
      '{"id":"60000000-0000-0000-0000-000000000108","fields":{"kind":"vision","title":"Denied"}}');
    raise exception 'Unauthorized create succeeded';
  exception when others then if sqlerrm='Unauthorized create succeeded' then raise; end if; end;
end $$;
reset role;
do $$ begin
  if has_function_privilege('anon','public.apply_strategic_operation(uuid,text,jsonb,jsonb)','EXECUTE') then
    raise exception 'Anon can execute strategy RPC'; end if;
  if has_function_privilege('authenticated','public.apply_offline_operation_core(uuid,text,jsonb,jsonb)','EXECUTE') then
    raise exception 'Authenticated can bypass transition timestamp wrapper'; end if;
  if (select count(*) from pg_class where oid in ('public.strategic_nodes'::regclass,'public.strategic_links'::regclass,
    'public.strategic_updates'::regclass,'public.strategic_changes'::regclass) and relrowsecurity)<>4 then raise exception 'Strategic RLS missing'; end if;
end $$;
