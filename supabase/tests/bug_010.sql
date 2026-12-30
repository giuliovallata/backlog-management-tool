-- BUG-010 on disposable PostgreSQL after 00012 + 00013.
do $$
declare v_header text;
begin
  if public.story_is_ready(E'Descrizione\nAcceptance Criteria:\n\t', 3) then
    raise exception 'Original empty-AC reproduction was accepted'; end if;
  if public.story_is_ready(E' \t\r\nAcceptance Criteria:\n- Risultato', 3)
    or public.story_is_ready(chr(160)||chr(8195)||E'\nAcceptance Criteria:\n- Risultato', 3)
    or public.story_is_ready(E'- * 2)\r\n• 3.\nAcceptance Criteria:\n- Risultato', 3)
    or public.story_is_ready('Descrizione senza criteri', 3)
    or public.story_is_ready(E'Descrizione\nAcceptance Criteria:\n', 3)
    or public.story_is_ready(E'Descrizione\nAcceptance Criteria:\n-\n*\n•\n1.\n2)\n- * • 3. ', 3)
    or public.story_is_ready('Descrizione'||E'\nAcceptance Criteria:\n'||chr(8195)||chr(65279), 3)
    or public.story_is_ready(E'Descrizione\r\nAcceptance Criteria:\r\n\t', 3)
    or public.story_is_ready(E'Descrizione\nAcceptance Criteria:\n- Risultato', null) then
    raise exception 'Whitespace, marker or point boundary was accepted'; end if;
  foreach v_header in array array['Acceptance Criteria','Criteri di accettazione'] loop
    if not public.story_is_ready('Descrizione'||E'\r\n'||v_header||E':\r\n- \t\r\n2) Esito verificato', 0.25)
      or not public.story_is_ready('Descrizione legacy'||E'\n'||v_header||': esito verificato', 3) then
      raise exception 'Real criteria rejected for %',v_header; end if;
  end loop;
  if has_function_privilege('authenticated','public.story_is_ready(text,numeric)','EXECUTE')
    or has_function_privilege('anon','public.story_is_ready(text,numeric)','EXECUTE')
    or (select count(*) from pg_trigger where tgname='guard_story_ready_sprint_link' and not tgisinternal)<>1 then
    raise exception '00013 changed grants or trigger'; end if;
end $$;

insert into public.activities(id,owner_id,title,type,description,estimate_points,rank)
  values ('30000000-0000-0000-0000-000000000184','00000000-0000-0000-0000-000000000181',
    'Whitespace AC','story',E'Descrizione\nAcceptance Criteria:\n\t',3,4096);
do $$ begin
  begin
    insert into public.sprint_activities(sprint_id,activity_id,owner_id) values
      ('20000000-0000-0000-0000-000000000181','30000000-0000-0000-0000-000000000184','00000000-0000-0000-0000-000000000181');
    raise exception 'Direct insert accepted';
  exception when check_violation then null; end;
  begin
    update public.sprint_activities set activity_id='30000000-0000-0000-0000-000000000184'
      where activity_id='30000000-0000-0000-0000-000000000183';
    raise exception 'Direct update accepted';
  exception when check_violation then null; end;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000181',false);
do $$
declare
  v_sprint uuid := '20000000-0000-0000-0000-000000000181';
  v_story uuid := '30000000-0000-0000-0000-000000000184';
  v_version bigint := (select sync_version from public.sprints where id='20000000-0000-0000-0000-000000000181');
begin
  begin
    perform public.add_sprint_activity(v_sprint,v_story);
    raise exception 'RPC accepted';
  exception when check_violation then null; end;
  begin
    perform public.apply_offline_operation('40000000-0000-0000-0000-000000000184','sprint_add',
      jsonb_build_object('sprint_id',v_sprint,'activity_id',v_story),
      jsonb_build_object('sprint_version',v_version,'activity_version',1));
    raise exception 'Offline replay accepted';
  exception when check_violation then null; end;
  begin
    perform public.apply_offline_operation('40000000-0000-0000-0000-000000000185','transition',
      jsonb_build_object('activity_id',v_story,'status','in_progress','at',clock_timestamp(),
        'new_session_id','50000000-0000-0000-0000-000000000184','include_sprint_id',v_sprint),
      jsonb_build_object('target_version',1,'current_id',null,'current_session_id',null,'sprint_id',null,
        'active_sprint_id',v_sprint,'active_sprint_version',v_version));
    raise exception 'Compound transition accepted';
  exception when check_violation then null; end;
  if exists (select 1 from public.sprint_activities where activity_id=v_story)
    or (select status from public.activities where id=v_story)<>'todo'
    or exists (select 1 from public.time_sessions where owner_id='00000000-0000-0000-0000-000000000181' and ended_at is null)
    or exists (select 1 from public.sync_receipts where operation_id in
      ('40000000-0000-0000-0000-000000000184','40000000-0000-0000-0000-000000000185')) then
    raise exception 'Rejected operations changed link, WIP, timer or receipts'; end if;
end $$;
reset role;
