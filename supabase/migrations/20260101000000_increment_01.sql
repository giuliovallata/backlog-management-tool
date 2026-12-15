create table public.authorized_users (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.authorized_users enable row level security;

create function public.is_authorized() returns boolean language sql stable security definer
set search_path = '' as $$
  select exists (select 1 from public.authorized_users where user_id = (select auth.uid()));
$$;
revoke all on function public.is_authorized() from public;
grant execute on function public.is_authorized() to authenticated;

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  description text not null default '',
  type text not null check (type in ('story','task','subtask')),
  parent_id uuid references public.activities(id) on delete restrict,
  priority text not null default 'none' check (priority in ('highest','high','medium','low','none')),
  rank bigint not null,
  status text not null default 'todo' check (status in ('todo','in_progress','blocked','done')),
  estimate_points numeric(7,2),
  estimate_minutes integer,
  due_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint estimate_kind check (
    (type = 'story' and estimate_minutes is null and (estimate_points is null or estimate_points > 0))
    or (type in ('task','subtask') and estimate_points is null and (estimate_minutes is null or estimate_minutes > 0))
  ),
  constraint parent_kind check ((type = 'subtask') = (parent_id is not null))
);
create index activities_backlog_idx on public.activities(owner_id, priority, rank, id);
create index activities_parent_idx on public.activities(parent_id);
alter table public.activities enable row level security;
create policy activities_select on public.activities for select to authenticated using
  (owner_id = (select auth.uid()) and (select public.is_authorized()));
create policy activities_insert on public.activities for insert to authenticated with check
  (owner_id = (select auth.uid()) and (select public.is_authorized()));
create policy activities_update on public.activities for update to authenticated using
  (owner_id = (select auth.uid()) and (select public.is_authorized())) with check
  (owner_id = (select auth.uid()) and (select public.is_authorized()));
create policy activities_delete on public.activities for delete to authenticated using
  (owner_id = (select auth.uid()) and (select public.is_authorized()));

create function public.validate_activity() returns trigger language plpgsql set search_path = '' as $$
declare parent_owner uuid; parent_type text;
begin
  if new.type = 'subtask' then
    select owner_id, type into parent_owner, parent_type from public.activities where id = new.parent_id;
    if parent_owner is distinct from new.owner_id or parent_type is distinct from 'story' then
      raise exception 'Il subtask richiede una story dello stesso account';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    if new.owner_id <> old.owner_id then raise exception 'Il proprietario non può cambiare'; end if;
    if exists (select 1 from public.activities where parent_id = new.id)
      and (new.type <> 'story' or new.owner_id <> old.owner_id) then
      raise exception 'La story contiene subtask';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger validate_activity before insert or update on public.activities
for each row execute function public.validate_activity();

create function public.assign_activity_rank() returns trigger language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text || new.priority, 0));
  select coalesce(max(rank), 0) + 1024 into new.rank from public.activities
    where owner_id = new.owner_id and priority = new.priority and id <> new.id;
  return new;
end;
$$;
create trigger assign_activity_rank before insert or update of priority on public.activities
for each row execute function public.assign_activity_rank();

create function public.reorder_activities(p_priority text, p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare item_id uuid; item_count integer; index_no integer := 0;
begin
  if (select auth.uid()) is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  if p_priority not in ('highest','high','medium','low','none') or p_ids is null then
    raise exception 'Ordine non valido';
  end if;
  perform pg_advisory_xact_lock(hashtextextended((select auth.uid())::text || p_priority, 0));
  select count(*) into item_count from public.activities
    where owner_id = (select auth.uid()) and priority = p_priority;
  if item_count <> array_length(p_ids, 1) or
    item_count <> (select count(distinct x) from unnest(p_ids) x) or
    exists (select 1 from unnest(p_ids) x where not exists
      (select 1 from public.activities a where a.id = x and a.owner_id = (select auth.uid()) and a.priority = p_priority)) then
    raise exception 'La lista deve contenere tutte le attività del livello';
  end if;
  foreach item_id in array p_ids loop
    index_no := index_no + 1;
    update public.activities set rank = index_no * 1024 where id = item_id;
  end loop;
end;
$$;
revoke all on function public.reorder_activities(text, uuid[]) from public;
grant execute on function public.reorder_activities(text, uuid[]) to authenticated;
