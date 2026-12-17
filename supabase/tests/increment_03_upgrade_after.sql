do $$ begin
  if (select lifecycle_state from public.sprints where id='20000000-0000-0000-0000-000000000021') <> 'closed' or
    (select closed_at from public.sprints where id='20000000-0000-0000-0000-000000000021') is null or
    (select sync_version from public.sprints where id='20000000-0000-0000-0000-000000000021') <> 1 then
    raise exception 'Closed Sprint was not preserved by offline migration';
  end if;
  if (select count(*) from public.activities where owner_id='00000000-0000-0000-0000-000000000021'
    and status='in_progress' and legacy_wip) <> 2 then
    raise exception 'Legacy activities changed during offline migration';
  end if;
end $$;
