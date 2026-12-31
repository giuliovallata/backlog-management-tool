-- Existing closed Sprints keep their data and have no fabricated Review.
do $$ begin
  if exists(select 1 from public.sprint_reviews r join public.sprints s on s.id=r.sprint_id
    where s.closed_at<r.finalized_at-interval '1 minute') then raise exception 'Legacy Review fabricated'; end if;
  if has_function_privilege('authenticated','public.apply_review_operation(uuid,text,jsonb,jsonb)','EXECUTE')
    or has_function_privilege('anon','public.close_sprint(uuid,boolean)','EXECUTE') then
    raise exception 'Private Review RPC exposed'; end if;
end $$;
