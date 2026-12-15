-- US03.3–US04.3 and US03.7–US03.8. Existing rows and estimates are preserved.
alter table public.activities add column archived_at timestamptz;
alter table public.activities add column legacy_wip boolean not null default false;
update public.activities set legacy_wip = true where status = 'in_progress';
create unique index activities_one_current_wip on public.activities(owner_id)
  where status = 'in_progress' and not legacy_wip;
revoke delete, truncate, references, trigger on public.activities from authenticated;

create function public.guard_activity_work() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then
      if new.status <> 'todo' or new.legacy_wip or new.archived_at is not null then
        raise exception 'Le nuove attività iniziano in To Do';
      end if;
    elsif new.status is distinct from old.status or new.legacy_wip is distinct from old.legacy_wip
      or new.archived_at is distinct from old.archived_at then
      raise exception 'Usa le operazioni protette per stato e archivio';
    elsif old.archived_at is not null then
      raise exception 'Un attività archiviata non può essere modificata';
    end if;
    if tg_op = 'UPDATE' and exists (
      select 1 from public.sprint_activities sa join public.sprints s on s.id = sa.sprint_id
      where sa.activity_id = old.id and s.closed_at is null
    ) and (new.type is distinct from old.type or new.parent_id is distinct from old.parent_id
      or (new.type = 'story' and new.estimate_points is null)
      or (new.type <> 'story' and new.estimate_minutes is null)) then
      raise exception 'Mantieni tipo, parentela e stima delle attività pianificate';
    end if;
    if tg_op = 'UPDATE' and (new.type is distinct from old.type or new.parent_id is distinct from old.parent_id)
      and (exists (select 1 from public.time_sessions where activity_id = old.id)
        or exists (select 1 from public.sprint_activities where activity_id = old.id)) then
      raise exception 'Tipo e parentela non possono cambiare dopo pianificazione o tracciamento';
    end if;
  end if;
  return new;
end;
$$;
create trigger guard_activity_work before insert or update on public.activities
for each row execute function public.guard_activity_work();

create table public.sprint_activities (
  sprint_id uuid not null references public.sprints(id) on delete restrict,
  activity_id uuid not null references public.activities(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete cascade,
  added_at timestamptz not null default now(),
  closed_snapshot jsonb,
  primary key (sprint_id, activity_id)
);
create index sprint_activities_owner on public.sprint_activities(owner_id, sprint_id);
alter table public.sprint_activities enable row level security;
create policy sprint_activities_select on public.sprint_activities for select to authenticated using
  (owner_id = (select auth.uid()) and (select public.is_authorized()));
grant select on public.sprint_activities to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.sprint_activities from authenticated;
revoke all on public.sprint_activities from anon;

create table public.time_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  activity_id uuid not null references public.activities(id) on delete restrict,
  sprint_id uuid references public.sprints(id) on delete restrict,
  started_at timestamptz not null,
  ended_at timestamptz,
  constraint session_time_order check (ended_at is null or ended_at >= started_at)
);
create unique index time_sessions_one_open_per_owner on public.time_sessions(owner_id) where ended_at is null;
create index time_sessions_activity on public.time_sessions(owner_id, activity_id, started_at desc);
create index time_sessions_sprint on public.time_sessions(owner_id, sprint_id, started_at desc);
alter table public.time_sessions enable row level security;
create policy time_sessions_select on public.time_sessions for select to authenticated using
  (owner_id = (select auth.uid()) and (select public.is_authorized()));
grant select on public.time_sessions to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.time_sessions from authenticated;
revoke all on public.time_sessions from anon;

create function public.add_sprint_activity(p_sprint_id uuid, p_activity_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := (select auth.uid()); v_sprint public.sprints%rowtype; v_activity public.activities%rowtype;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text, 0));
  select * into v_sprint from public.sprints where id = p_sprint_id and owner_id = v_owner and closed_at is null for update;
  if not found then raise exception 'Sprint attivo non trovato'; end if;
  select * into v_activity from public.activities where id = p_activity_id and owner_id = v_owner and archived_at is null for update;
  if not found then raise exception 'Attività non disponibile'; end if;
  if v_activity.status = 'in_progress' then raise exception 'Ferma attività prima di aggiungerla allo Sprint'; end if;
  if (v_activity.type = 'story' and v_activity.estimate_points is null) or
    (v_activity.type <> 'story' and v_activity.estimate_minutes is null) then
    raise exception 'La stima è obbligatoria per pianificare';
  end if;
  if v_activity.type = 'subtask' and not exists (
    select 1 from public.sprint_activities where sprint_id = p_sprint_id and activity_id = v_activity.parent_id
  ) then raise exception 'Aggiungi prima la User Story allo Sprint'; end if;
  insert into public.sprint_activities(sprint_id, activity_id, owner_id)
    values (p_sprint_id, p_activity_id, v_owner) on conflict do nothing;
end;
$$;
revoke all on function public.add_sprint_activity(uuid,uuid) from public;
grant execute on function public.add_sprint_activity(uuid,uuid) to authenticated;

create function public.remove_sprint_activity(p_sprint_id uuid, p_activity_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := (select auth.uid()); v_activity public.activities%rowtype;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text, 0));
  if not exists (select 1 from public.sprints where id = p_sprint_id and owner_id = v_owner and closed_at is null) then
    raise exception 'Sprint attivo non trovato';
  end if;
  select * into v_activity from public.activities where id = p_activity_id and owner_id = v_owner;
  if not found then raise exception 'Attività non trovata'; end if;
  if v_activity.status = 'in_progress' then raise exception 'Ferma attività prima di rimuoverla dallo Sprint'; end if;
  if v_activity.type = 'story' and exists (
    select 1 from public.sprint_activities sa join public.activities a on a.id = sa.activity_id
      where sa.sprint_id = p_sprint_id and a.parent_id = p_activity_id
  ) then raise exception 'Rimuovi prima i Subtask di questa User Story'; end if;
  delete from public.sprint_activities where sprint_id = p_sprint_id and activity_id = p_activity_id and owner_id = v_owner;
end;
$$;
revoke all on function public.remove_sprint_activity(uuid,uuid) from public;
grant execute on function public.remove_sprint_activity(uuid,uuid) to authenticated;

create function public.transition_activity(
  p_activity_id uuid, p_status text, p_confirm_switch boolean default false, p_expected_current uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := (select auth.uid()); v_target public.activities%rowtype;
  v_current public.activities%rowtype; v_now timestamptz; v_sprint_id uuid;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  if p_status not in ('todo','in_progress','blocked','done') or p_status is null then raise exception 'Stato non valido'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text, 0));
  select * into v_target from public.activities where id = p_activity_id and owner_id = v_owner and archived_at is null for update;
  if not found then raise exception 'Attività non disponibile'; end if;
  if v_target.legacy_wip then raise exception 'Regolarizza prima le attività In Progress precedenti'; end if;
  if v_target.status = p_status then return jsonb_build_object('changed', false); end if;
  if p_status = 'in_progress' then
    if exists (select 1 from public.activities where owner_id = v_owner and legacy_wip) then
      raise exception 'Regolarizza prima le attività In Progress precedenti';
    end if;
    select * into v_current from public.activities where owner_id = v_owner and status = 'in_progress' and id <> p_activity_id for update;
    if found then
      if not p_confirm_switch then
        return jsonb_build_object('requires_confirmation', true, 'current_id', v_current.id, 'current_title', v_current.title);
      end if;
      if p_expected_current is distinct from v_current.id then raise exception 'L attività corrente è cambiata, riprova'; end if;
    elsif p_confirm_switch and p_expected_current is not null then
      raise exception 'L attività corrente è cambiata, riprova';
    end if;
  end if;
  v_now := clock_timestamp();
  if v_target.status = 'in_progress' then
    update public.time_sessions set ended_at = v_now where owner_id = v_owner and activity_id = p_activity_id and ended_at is null;
    if not found then raise exception 'Sessione attiva mancante'; end if;
  end if;
  if v_current.id is not null then
    update public.time_sessions set ended_at = v_now where owner_id = v_owner and activity_id = v_current.id and ended_at is null;
    if not found then raise exception 'Sessione attiva mancante'; end if;
    update public.activities set status = 'todo' where id = v_current.id;
  end if;
  update public.activities set status = p_status where id = p_activity_id;
  if p_status = 'in_progress' then
    select s.id into v_sprint_id from public.sprints s
      join public.sprint_activities sa on sa.sprint_id = s.id and sa.activity_id = p_activity_id
      where s.owner_id = v_owner and s.closed_at is null;
    insert into public.time_sessions(owner_id, activity_id, sprint_id, started_at)
      values (v_owner, p_activity_id, v_sprint_id, v_now);
  end if;
  return jsonb_build_object('changed', true);
end;
$$;
revoke all on function public.transition_activity(uuid,text,boolean,uuid) from public;
grant execute on function public.transition_activity(uuid,text,boolean,uuid) to authenticated;

create function public.regularize_legacy_wip(p_resume_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := (select auth.uid()); v_now timestamptz; v_sprint_id uuid;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text, 0));
  if not exists (select 1 from public.activities where owner_id = v_owner and legacy_wip) then
    raise exception 'Nessuna attività da regolarizzare';
  end if;
  if p_resume_id is not null and not exists (
    select 1 from public.activities where id = p_resume_id and owner_id = v_owner and legacy_wip and archived_at is null
  ) then raise exception 'Attività da riprendere non valida'; end if;
  if exists (select 1 from public.time_sessions where owner_id = v_owner and ended_at is null) then
    raise exception 'Esiste già una sessione attiva';
  end if;
  update public.activities set status = 'todo', legacy_wip = false where owner_id = v_owner and legacy_wip;
  if p_resume_id is not null then
    v_now := clock_timestamp();
    update public.activities set status = 'in_progress' where id = p_resume_id;
    select s.id into v_sprint_id from public.sprints s join public.sprint_activities sa on sa.sprint_id = s.id
      where s.owner_id = v_owner and s.closed_at is null and sa.activity_id = p_resume_id;
    insert into public.time_sessions(owner_id, activity_id, sprint_id, started_at)
      values (v_owner, p_resume_id, v_sprint_id, v_now);
  end if;
end;
$$;
revoke all on function public.regularize_legacy_wip(uuid) from public;
grant execute on function public.regularize_legacy_wip(uuid) to authenticated;

create function public.archive_activity(p_activity_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := (select auth.uid()); v_activity public.activities%rowtype;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text, 0));
  select * into v_activity from public.activities where id = p_activity_id and owner_id = v_owner and archived_at is null for update;
  if not found then raise exception 'Attività non disponibile'; end if;
  if v_activity.status = 'in_progress' then raise exception 'Ferma attività prima di archiviarla'; end if;
  if exists (select 1 from public.activities where parent_id = p_activity_id and archived_at is null) then
    raise exception 'Archivia prima i Subtask';
  end if;
  if exists (select 1 from public.sprint_activities sa join public.sprints s on s.id = sa.sprint_id
    where sa.activity_id = p_activity_id and s.closed_at is null) then
    raise exception 'Rimuovi attività dallo Sprint prima di archiviarla';
  end if;
  update public.activities set archived_at = clock_timestamp() where id = p_activity_id;
end;
$$;
revoke all on function public.archive_activity(uuid) from public;
grant execute on function public.archive_activity(uuid) to authenticated;

create function public.close_sprint(p_sprint_id uuid, p_confirm_stop boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := (select auth.uid()); v_now timestamptz; v_count integer; v_metrics jsonb;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text, 0));
  if not exists (select 1 from public.sprints where id = p_sprint_id and owner_id = v_owner and closed_at is null for update) then
    raise exception 'Sprint attivo non trovato';
  end if;
  select count(*) into v_count from public.time_sessions where owner_id = v_owner and sprint_id = p_sprint_id and ended_at is null;
  if v_count > 0 and not p_confirm_stop then return jsonb_build_object('requires_confirmation', true, 'active_count', v_count); end if;
  v_now := clock_timestamp();
  update public.activities set status = 'todo' where id in
    (select activity_id from public.time_sessions where owner_id = v_owner and sprint_id = p_sprint_id and ended_at is null);
  update public.time_sessions set ended_at = v_now where owner_id = v_owner and sprint_id = p_sprint_id and ended_at is null;
  update public.sprint_activities sa set closed_snapshot = jsonb_build_object(
    'title', a.title, 'type', a.type, 'parent_id', a.parent_id, 'priority', a.priority,
    'rank', a.rank, 'status', a.status, 'estimate_points', a.estimate_points,
    'estimate_minutes', a.estimate_minutes, 'archived_at', a.archived_at
  ) from public.activities a where sa.sprint_id = p_sprint_id and sa.activity_id = a.id;
  select jsonb_build_object(
    'capacity_minutes', s.capacity_minutes, 'capacity_sp', s.capacity_sp,
    'actual_seconds', coalesce((select sum(extract(epoch from ts.ended_at - ts.started_at))
      from public.time_sessions ts where ts.sprint_id = s.id), 0),
    'independent_task_estimate_minutes', coalesce((select sum(a.estimate_minutes)
      from public.sprint_activities sa join public.activities a on a.id = sa.activity_id
      where sa.sprint_id = s.id and a.type = 'task'), 0),
    'planned_sp', coalesce((select sum(a.estimate_points)
      from public.sprint_activities sa join public.activities a on a.id = sa.activity_id
      where sa.sprint_id = s.id and a.type = 'story'), 0),
    'completed_sp', coalesce((select sum(a.estimate_points)
      from public.sprint_activities sa join public.activities a on a.id = sa.activity_id
      where sa.sprint_id = s.id and a.type = 'story' and a.status = 'done'), 0),
    'total_count', (select count(*) from public.sprint_activities where sprint_id = s.id),
    'completed_count', (select count(*) from public.sprint_activities sa join public.activities a on a.id = sa.activity_id
      where sa.sprint_id = s.id and a.status = 'done')
  ) into v_metrics from public.sprints s where s.id = p_sprint_id;
  update public.sprints set closed_at = v_now, closed_metrics = v_metrics where id = p_sprint_id;
  return jsonb_build_object('closed', true);
end;
$$;
revoke all on function public.close_sprint(uuid,boolean) from public;
grant execute on function public.close_sprint(uuid,boolean) to authenticated;

-- Preserve Increment 1 ordering after activities have been archived.
create or replace function public.reorder_activities(p_priority text, p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare item_id uuid; item_count integer; index_no integer := 0;
begin
  if (select auth.uid()) is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  if p_priority not in ('highest','high','medium','low','none') or p_ids is null then raise exception 'Ordine non valido'; end if;
  perform pg_advisory_xact_lock(hashtextextended((select auth.uid())::text || p_priority, 0));
  select count(*) into item_count from public.activities
    where owner_id = (select auth.uid()) and priority = p_priority and archived_at is null;
  if item_count <> coalesce(array_length(p_ids, 1), 0) or
    item_count <> (select count(distinct x) from unnest(p_ids) x) or
    exists (select 1 from unnest(p_ids) x where not exists
      (select 1 from public.activities a where a.id = x and a.owner_id = (select auth.uid())
        and a.priority = p_priority and a.archived_at is null)) then
    raise exception 'La lista deve contenere tutte le attività visibili del livello';
  end if;
  foreach item_id in array p_ids loop
    index_no := index_no + 1;
    update public.activities set rank = index_no * 1024 where id = item_id;
  end loop;
end;
$$;
