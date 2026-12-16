-- Disposable PostgreSQL test database only.
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000031');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000031');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000031',false);
insert into public.activities(id,owner_id,title,type,rank) values
  ('30000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000031','Dispositivo A','task',0),
  ('30000000-0000-0000-0000-000000000032','00000000-0000-0000-0000-000000000031','Dispositivo B','task',0);
reset role;
