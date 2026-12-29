-- Disposable fixture for concurrent refinement/planning serialization.
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000191');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000191');
insert into public.sprints(id,owner_id,starts_on,ends_on,capacity_minutes,capacity_sp)
  values ('20000000-0000-0000-0000-000000000191','00000000-0000-0000-0000-000000000191',current_date,current_date+6,480,8);
insert into public.activities(id,owner_id,title,type,description,estimate_points,rank)
  values ('30000000-0000-0000-0000-000000000191','00000000-0000-0000-0000-000000000191',
    'Concurrent Story','story',E'Summary\nAcceptance Criteria:\n- Observable result',2,1024);
