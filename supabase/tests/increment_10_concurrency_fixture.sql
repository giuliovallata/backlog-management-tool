-- Two independent owners for race and rollback checks, local database only.
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000225'),('00000000-0000-0000-0000-000000000226');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000225'),('00000000-0000-0000-0000-000000000226');
insert into public.sprints(id,owner_id,starts_on,ends_on,goal,capacity_minutes,capacity_sp) values
  ('20000000-0000-0000-0000-000000000225','00000000-0000-0000-0000-000000000225',current_date,current_date+6,null,0,0),
  ('20000000-0000-0000-0000-000000000226','00000000-0000-0000-0000-000000000226',current_date,current_date+6,null,0,0);
create table public.review_test_payload(sprint_id uuid primary key,content jsonb not null);
grant select on public.review_test_payload to authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000225',false);
insert into public.review_test_payload values('20000000-0000-0000-0000-000000000225',
  jsonb_build_object('baseline',public.review_baseline('20000000-0000-0000-0000-000000000225'),
    'assessment','undefined','rationale','','decisions','{}'::jsonb,'adaptations','[]'::jsonb));
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000226',false);
insert into public.review_test_payload values('20000000-0000-0000-0000-000000000226',
  jsonb_build_object('baseline',public.review_baseline('20000000-0000-0000-0000-000000000226'),
    'assessment','undefined','rationale','','decisions','{}'::jsonb,
    'adaptations',jsonb_build_array(jsonb_build_object('id','30000000-0000-0000-0000-000000000226',
      'kind','create','confirmed',true,'fields',jsonb_build_object('title','','type','task','description','')))));
insert into public.sprint_review_drafts(sprint_id,owner_id,content) select sprint_id,
  case when sprint_id='20000000-0000-0000-0000-000000000225' then '00000000-0000-0000-0000-000000000225'::uuid
    else '00000000-0000-0000-0000-000000000226'::uuid end,content from public.review_test_payload;

-- Separate owners for missing decisions, stale snapshot and WIP rejection.
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000228'),('00000000-0000-0000-0000-000000000229');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000228'),('00000000-0000-0000-0000-000000000229');
insert into public.sprints(id,owner_id,starts_on,ends_on,goal,capacity_minutes,capacity_sp) values
  ('20000000-0000-0000-0000-000000000228','00000000-0000-0000-0000-000000000228',current_date,current_date+6,null,60,0),
  ('20000000-0000-0000-0000-000000000229','00000000-0000-0000-0000-000000000229',current_date,current_date+6,null,60,0);
insert into public.activities(id,owner_id,title,type,priority,rank,status,estimate_minutes) values
  ('30000000-0000-0000-0000-000000000228','00000000-0000-0000-0000-000000000228','Residuo','task','medium',1024,'todo',30),
  ('30000000-0000-0000-0000-000000000229','00000000-0000-0000-0000-000000000229','Timer','task','medium',1024,'in_progress',30);
insert into public.sprint_activities(sprint_id,activity_id,owner_id) values
  ('20000000-0000-0000-0000-000000000228','30000000-0000-0000-0000-000000000228','00000000-0000-0000-0000-000000000228'),
  ('20000000-0000-0000-0000-000000000229','30000000-0000-0000-0000-000000000229','00000000-0000-0000-0000-000000000229');
insert into public.time_sessions(id,owner_id,activity_id,sprint_id,started_at) values
  ('50000000-0000-0000-0000-000000000229','00000000-0000-0000-0000-000000000229',
    '30000000-0000-0000-0000-000000000229','20000000-0000-0000-0000-000000000229',clock_timestamp()-interval '10 minutes');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000228',false);
insert into public.review_test_payload values('20000000-0000-0000-0000-000000000228',
  jsonb_build_object('baseline',public.review_baseline('20000000-0000-0000-0000-000000000228'),
    'assessment','undefined','rationale','','decisions','{}'::jsonb,'adaptations','[]'::jsonb));
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000229',false);
insert into public.review_test_payload values('20000000-0000-0000-0000-000000000229',
  jsonb_build_object('baseline',public.review_baseline('20000000-0000-0000-0000-000000000229'),
    'assessment','undefined','rationale','','decisions',jsonb_build_object(
      '30000000-0000-0000-0000-000000000229',jsonb_build_object('action','keep','confirmed',true)),
    'adaptations','[]'::jsonb));
insert into public.sprint_review_drafts(sprint_id,owner_id,content) select sprint_id,
  case when sprint_id='20000000-0000-0000-0000-000000000228' then '00000000-0000-0000-0000-000000000228'::uuid
    else '00000000-0000-0000-0000-000000000229'::uuid end,content from public.review_test_payload
  where sprint_id in ('20000000-0000-0000-0000-000000000228','20000000-0000-0000-0000-000000000229');

insert into auth.users(id) values ('00000000-0000-0000-0000-000000000231');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000231');
insert into public.sprints(id,owner_id,starts_on,ends_on,goal,capacity_minutes,capacity_sp)
  values('20000000-0000-0000-0000-000000000231','00000000-0000-0000-0000-000000000231',current_date,current_date+6,null,60,0);
insert into public.activities(id,owner_id,title,type,priority,rank,status,estimate_minutes)
  values('30000000-0000-0000-0000-000000000231','00000000-0000-0000-0000-000000000231','Originale','task','medium',1024,'todo',30);
insert into public.sprint_activities(sprint_id,activity_id,owner_id)
  values('20000000-0000-0000-0000-000000000231','30000000-0000-0000-0000-000000000231','00000000-0000-0000-0000-000000000231');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000231',false);
insert into public.review_test_payload values('20000000-0000-0000-0000-000000000231',
  jsonb_build_object('baseline',public.review_baseline('20000000-0000-0000-0000-000000000231'),
    'assessment','undefined','rationale','','decisions',jsonb_build_object(
      '30000000-0000-0000-0000-000000000231',jsonb_build_object('action','keep','confirmed',true)),
    'adaptations','[]'::jsonb));
insert into public.sprint_review_drafts(sprint_id,owner_id,content)
  select sprint_id,'00000000-0000-0000-0000-000000000231',content from public.review_test_payload
  where sprint_id='20000000-0000-0000-0000-000000000231';
