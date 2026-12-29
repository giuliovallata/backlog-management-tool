-- Run only on the isolated 00012 copy. This reproduces the historical bug.
insert into public.activities(id,owner_id,title,type,description,estimate_points,rank)
  values ('30000000-0000-0000-0000-000000000193','00000000-0000-0000-0000-000000000191',
    'Legacy whitespace AC','story',E'Descrizione\nAcceptance Criteria:\n\t',2,4096);
do $$ begin
  if not public.story_is_ready(E'Descrizione\nAcceptance Criteria:\n\t',2) then
    raise exception '00012 reproduction unexpectedly failed'; end if;
end $$;
insert into public.sprint_activities(sprint_id,activity_id,owner_id)
  values ('20000000-0000-0000-0000-000000000191','30000000-0000-0000-0000-000000000193','00000000-0000-0000-0000-000000000191');
