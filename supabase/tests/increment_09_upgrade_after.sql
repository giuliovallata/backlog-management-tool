do $$ begin
  if (select count(*) from public.sprint_activities where sprint_id='20000000-0000-0000-0000-000000000191')<>1
    or (select public.story_is_ready(description,estimate_points) from public.activities where id='30000000-0000-0000-0000-000000000191') then
    raise exception 'Legacy not-Ready association was modified';
  end if;
end $$;
insert into public.activities(id,owner_id,title,type,parent_id,estimate_minutes,rank)
  values ('30000000-0000-0000-0000-000000000192','00000000-0000-0000-0000-000000000191','Legacy child','subtask','30000000-0000-0000-0000-000000000191',30,1024);
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000191',false);
do $$ begin
  perform public.add_sprint_activity('20000000-0000-0000-0000-000000000191','30000000-0000-0000-0000-000000000192');
  if (select count(*) from public.sprint_activities where sprint_id='20000000-0000-0000-0000-000000000191')<>2 then
    raise exception 'Subtask was incorrectly subject to Ready';
  end if;
end $$;
reset role;
