insert into auth.users(id) values ('00000000-0000-0000-0000-000000000071');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000071');
insert into public.activities(id,owner_id,title,type,rank,estimate_minutes) values
  ('30000000-0000-0000-0000-000000000071','00000000-0000-0000-0000-000000000071','Task A','task',0,60),
  ('30000000-0000-0000-0000-000000000072','00000000-0000-0000-0000-000000000071','Task B','task',0,60);
