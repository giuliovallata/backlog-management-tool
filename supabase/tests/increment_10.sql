-- Increment 10 on disposable PostgreSQL after 00013.
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000221');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000221');
insert into public.sprints(id,owner_id,starts_on,ends_on,goal,capacity_minutes,capacity_sp)
  values('20000000-0000-0000-0000-000000000221','00000000-0000-0000-0000-000000000221',current_date,current_date+6,'Consegna',480,5);
insert into public.activities(id,owner_id,title,description,type,priority,rank,status,estimate_points)
  values('30000000-0000-0000-0000-000000000221','00000000-0000-0000-0000-000000000221','Story originale',E'Sommario\nAcceptance Criteria:\n- Esito','story','high',1024,'todo',5);
insert into public.activities(id,owner_id,title,type,priority,rank,status,estimate_minutes)
  values('30000000-0000-0000-0000-000000000222','00000000-0000-0000-0000-000000000221','Task residuo','task','medium',1024,'blocked',60);
insert into public.sprint_activities(sprint_id,activity_id,owner_id) values
  ('20000000-0000-0000-0000-000000000221','30000000-0000-0000-0000-000000000221','00000000-0000-0000-0000-000000000221'),
  ('20000000-0000-0000-0000-000000000221','30000000-0000-0000-0000-000000000222','00000000-0000-0000-0000-000000000221');

do $$ begin
  if has_function_privilege('authenticated','public.close_sprint(uuid,boolean)','EXECUTE')
    or has_function_privilege('anon','public.apply_offline_operation(uuid,text,jsonb,jsonb)','EXECUTE')
    or has_table_privilege('authenticated','public.sprint_reviews','INSERT')
    or has_table_privilege('authenticated','public.sprint_review_drafts','UPDATE')
    or has_table_privilege('authenticated','public.review_candidates','DELETE') then
    raise exception 'Review grants too broad'; end if;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000221',false);
do $$
declare v_result jsonb;
begin
  v_result := public.apply_offline_operation('40000000-0000-0000-0000-000000000221','sprint_close',
    '{"id":"20000000-0000-0000-0000-000000000221"}'::jsonb,'{}'::jsonb);
  if v_result->>'reason'<>'review_required' then raise exception 'Legacy offline close bypassed Review'; end if;
  begin
    update public.sprints set closed_at=clock_timestamp() where id='20000000-0000-0000-0000-000000000221';
    raise exception 'Direct update bypassed Review';
  exception when others then
    if sqlerrm='Direct update bypassed Review' then raise; end if;
  end;
  begin
    perform public.close_sprint('20000000-0000-0000-0000-000000000221');
    raise exception 'Legacy close RPC bypassed Review';
  exception when others then
    if sqlerrm='Legacy close RPC bypassed Review' then raise; end if;
  end;
end $$;
reset role;

-- Build the exact server baseline as postgres under the same test JWT.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000221',false);
create temporary table review_test_content as select jsonb_build_object(
  'baseline',public.review_baseline('20000000-0000-0000-0000-000000000221'),
  'assessment','partial','rationale','Una parte consegnata, lavoro residuo esplicito',
  'decisions',jsonb_build_object(
    '30000000-0000-0000-0000-000000000221',jsonb_build_object('action','refine','confirmed',true,
      'fields',jsonb_build_object('title','Story residua','description',E'Residuo\nAcceptance Criteria:\n- Nuovo esito','estimate_points',3)),
    '30000000-0000-0000-0000-000000000222',jsonb_build_object('action','archive','confirmed',true)),
  'adaptations',jsonb_build_array(jsonb_build_object('id','30000000-0000-0000-0000-000000000223',
    'kind','create','confirmed',true,'fields',jsonb_build_object('title','Nuovo Task','description','Azione futura',
      'type','task','priority','medium','parent_id',null,'status','todo','estimate_points',null,'estimate_minutes',null,'due_date',null)))) as content;
grant select on review_test_content to authenticated;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000221',false);
do $$
declare v_content jsonb := (select content from review_test_content); v_result jsonb;
begin
  v_result := public.apply_offline_operation('40000000-0000-0000-0000-000000000222','review_save',
    jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000221','content',v_content),'{"revision":0}'::jsonb);
  if v_result->>'status'<>'applied' then raise exception 'Review save failed: %',v_result; end if;
  v_result := public.apply_offline_operation('40000000-0000-0000-0000-000000000222','review_save',
    jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000221','content',v_content),'{"revision":0}'::jsonb);
  if v_result->>'status'<>'applied' or (select revision from public.sprint_review_drafts where sprint_id='20000000-0000-0000-0000-000000000221')<>1 then
    raise exception 'Review save not idempotent'; end if;
  v_result := public.apply_offline_operation('40000000-0000-0000-0000-000000000224','review_finalize',
    jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000221','content',v_content),
    jsonb_build_object('revision',1,'baseline',v_content->'baseline'));
  if v_result->>'status'<>'applied' then raise exception 'Review finalize failed: %',v_result; end if;
  v_result := public.apply_offline_operation('40000000-0000-0000-0000-000000000224','review_finalize',
    jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000221','content',v_content),
    jsonb_build_object('revision',1,'baseline',v_content->'baseline'));
  if v_result->>'status'<>'applied' then raise exception 'Review retry failed'; end if;
  if (select count(*) from public.sprint_reviews where sprint_id='20000000-0000-0000-0000-000000000221')<>1 or
    (select count(*) from public.activities where id='30000000-0000-0000-0000-000000000223')<>1 or
    (select count(*) from public.review_candidates where sprint_id='20000000-0000-0000-0000-000000000221')<>1 or
    (select title from public.activities where id='30000000-0000-0000-0000-000000000221')<>'Story residua' or
    (select archived_at from public.activities where id='30000000-0000-0000-0000-000000000222') is null or
    (select before_snapshot->'activities'->0->>'title' from public.sprint_reviews where sprint_id='20000000-0000-0000-0000-000000000221')<>'Story originale' or
    (select (closed_metrics->>'planned_sp')::numeric from public.sprints where id='20000000-0000-0000-0000-000000000221')<>5 then
    raise exception 'Review atomic history/adaptations invalid'; end if;
end $$;
reset role;
insert into public.sprints(id,owner_id,starts_on,ends_on,goal,capacity_minutes,capacity_sp)
  values('20000000-0000-0000-0000-000000000223','00000000-0000-0000-0000-000000000221',current_date+7,current_date+13,null,60,3);
insert into public.sprint_activities(sprint_id,activity_id,owner_id)
  values('20000000-0000-0000-0000-000000000223','30000000-0000-0000-0000-000000000221','00000000-0000-0000-0000-000000000221');
delete from public.sprint_activities where sprint_id='20000000-0000-0000-0000-000000000223';
do $$ begin
  if (select superseded_at from public.review_candidates where activity_id='30000000-0000-0000-0000-000000000221') is null then
    raise exception 'Carryover candidate reappeared after planning removal'; end if;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000181',false);
do $$ begin
  if exists(select 1 from public.sprint_reviews where sprint_id='20000000-0000-0000-0000-000000000221') or
    exists(select 1 from public.review_candidates where sprint_id='20000000-0000-0000-0000-000000000221') then
    raise exception 'RLS exposed another owner Review'; end if;
end $$;
reset role;
