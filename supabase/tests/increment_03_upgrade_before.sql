-- Existing closed Sprint and legacy WIP before migration 00004.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000021',false);
insert into public.sprints(id,owner_id,starts_on,ends_on,capacity_minutes,capacity_sp)
  values ('20000000-0000-0000-0000-000000000021',auth.uid(),'2026-03-02','2026-03-08',480,5);
select public.close_sprint('20000000-0000-0000-0000-000000000021');
reset role;
