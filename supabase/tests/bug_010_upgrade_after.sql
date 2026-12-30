-- The 00013 predicate changes, but existing associations remain historical.
do $$ begin
  if public.story_is_ready(E'Descrizione\nAcceptance Criteria:\n\t',2)
    or (select count(*) from public.sprint_activities where sprint_id='20000000-0000-0000-0000-000000000191'
      and activity_id='30000000-0000-0000-0000-000000000193')<>1
    or (select status from public.activities where id='30000000-0000-0000-0000-000000000193')<>'todo' then
    raise exception '00013 changed legacy association or did not repair Ready'; end if;
  if (select count(*) from pg_trigger where tgname='guard_story_ready_sprint_link' and not tgisinternal)<>1 then
    raise exception '00013 replaced the trigger'; end if;
end $$;
