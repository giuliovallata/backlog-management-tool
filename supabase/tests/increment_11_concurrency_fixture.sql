insert into auth.users(id) values ('00000000-0000-0000-0000-000000000261');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000261');
create table public.planning_test_payload(owner_id uuid primary key,content jsonb not null);
grant select on public.planning_test_payload to authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000261',false);
insert into public.planning_test_payload values('00000000-0000-0000-0000-000000000261',
  jsonb_build_object('starts_on',current_date,'ends_on',current_date+6,'goal','Piano concorrente',
    'capacity_minutes',120,'capacity_sp',0,'selected_ids','[]'::jsonb,'target_sprint_id',null,
    'baseline',public.planning_baseline(),'forecast',null,'confirmed_overrun',false));
insert into public.sprint_planning_drafts(owner_id,content) select owner_id,content from public.planning_test_payload;

insert into auth.users(id) values ('00000000-0000-0000-0000-000000000263');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000263');
insert into public.activities(id,owner_id,title,description,type,priority,rank,status,estimate_points)
 values('30000000-0000-0000-0000-000000000263','00000000-0000-0000-0000-000000000263','Story concorrente',
 E'Risultato\nAcceptance Criteria:\n- Verificato','story','high',1024,'todo',3);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000263',false);
insert into public.planning_test_payload values('00000000-0000-0000-0000-000000000263',
  jsonb_build_object('starts_on',current_date,'ends_on',current_date+6,'goal','Goal concorrente',
    'capacity_minutes',120,'capacity_sp',4,'selected_ids',jsonb_build_array('30000000-0000-0000-0000-000000000263'),
    'target_sprint_id',null,'baseline',public.planning_baseline(),'forecast',null,'confirmed_overrun',false));
insert into public.sprint_planning_drafts(owner_id,content) select owner_id,content from public.planning_test_payload
  where owner_id='00000000-0000-0000-0000-000000000263';
