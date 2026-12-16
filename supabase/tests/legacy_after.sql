-- Run only on the same disposable database after migration 00003.
begin;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000021',false);
do $$ begin
  if (select count(*) from public.activities where owner_id=auth.uid() and status='in_progress' and legacy_wip) <> 2 then
    raise exception 'Legacy In Progress rows were changed or lost';
  end if;
  if (select count(*) from public.time_sessions where owner_id=auth.uid()) <> 0 then
    raise exception 'Retroactive sessions were invented';
  end if;
  begin
    perform public.transition_activity('30000000-0000-0000-0000-000000000021','todo');
    raise exception 'Legacy row changed without regularization';
  exception when raise_exception then
    if sqlerrm = 'Legacy row changed without regularization' then raise; end if;
  end;
end $$;
select public.regularize_legacy_wip('30000000-0000-0000-0000-000000000021');
do $$ begin
  if (select count(*) from public.activities where owner_id=auth.uid() and legacy_wip) <> 0 then raise exception 'Legacy flag remains'; end if;
  if (select status from public.activities where id='30000000-0000-0000-0000-000000000021') <> 'in_progress' then raise exception 'Chosen activity not resumed'; end if;
  if (select status from public.activities where id='30000000-0000-0000-0000-000000000022') <> 'todo' then raise exception 'Other legacy activity not stopped'; end if;
  if (select count(*) from public.time_sessions where owner_id=auth.uid() and ended_at is null) <> 1 then raise exception 'Exactly one active session required'; end if;
  if (select started_at from public.time_sessions where owner_id=auth.uid()) < clock_timestamp() - interval '30 seconds' then raise exception 'Session started in the past'; end if;
  if (select estimate_minutes from public.activities where id='30000000-0000-0000-0000-000000000022') <> 90 then raise exception 'Original estimate changed'; end if;
end $$;
reset role;
rollback;
