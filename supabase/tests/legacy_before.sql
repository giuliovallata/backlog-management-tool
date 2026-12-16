-- Run only on a disposable database after migration 00002 and before 00003.
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000021');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000021');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000021',false);
insert into public.activities(id,owner_id,title,type,priority,rank,status,estimate_minutes) values
  ('30000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000021','Legacy A','task','high',0,'in_progress',60),
  ('30000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000021','Legacy B','task','high',0,'in_progress',90);
reset role;
