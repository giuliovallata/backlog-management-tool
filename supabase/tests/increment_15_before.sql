-- Upgrade fixture: a draft already contains a Story with an unplanned child.
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000301'),('00000000-0000-0000-0000-000000000302');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000301'),('00000000-0000-0000-0000-000000000302');
insert into public.activities(id,owner_id,title,description,type,priority,rank,status,estimate_points)
 values('30000000-0000-0000-0000-000000000301','00000000-0000-0000-0000-000000000301','Story Ready',E'Sommario\nAcceptance Criteria:\n- Risultato','story','high',1024,'todo',3),
 ('30000000-0000-0000-0000-000000000304','00000000-0000-0000-0000-000000000301','Nuova Story',E'Sommario\nAcceptance Criteria:\n- Risultato','story','high',2048,'todo',2);
insert into public.activities(id,owner_id,title,type,parent_id,priority,rank,status,estimate_minutes)
 values('30000000-0000-0000-0000-000000000302','00000000-0000-0000-0000-000000000301','Subtask da rifinire','subtask','30000000-0000-0000-0000-000000000301','medium',1024,'todo',null),
 ('30000000-0000-0000-0000-000000000305','00000000-0000-0000-0000-000000000301','Secondo figlio','subtask','30000000-0000-0000-0000-000000000304','medium',1024,'todo',null);
insert into public.sprints(id,owner_id,starts_on,ends_on,goal,capacity_minutes,capacity_sp,lifecycle_state)
 values('20000000-0000-0000-0000-000000000301','00000000-0000-0000-0000-000000000301',current_date,current_date+6,'Goal',120,5,'draft');
insert into public.sprint_activities(sprint_id,activity_id,owner_id)
 values('20000000-0000-0000-0000-000000000301','30000000-0000-0000-0000-000000000301','00000000-0000-0000-0000-000000000301');
insert into public.strategic_nodes(id,owner_id,kind,title,description)
 values('60000000-0000-0000-0000-000000000301','00000000-0000-0000-0000-000000000301','vision','Visione esistente','Testo da mantenere');
create table public.inc15_closed_before as
select sa.sprint_id,sa.activity_id,sa.closed_snapshot from public.sprint_activities sa
join public.sprints s on s.id=sa.sprint_id where s.lifecycle_state='closed';
