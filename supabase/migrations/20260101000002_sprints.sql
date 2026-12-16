-- US03.1–US03.2. End date is inclusive in the user interface.
create table public.sprints (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  goal text,
  capacity_minutes integer not null check (capacity_minutes >= 0),
  capacity_sp numeric(7,2) not null check (capacity_sp >= 0),
  closed_at timestamptz,
  closed_metrics jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sprint_dates check (ends_on >= starts_on)
);
create unique index sprints_one_active_per_owner on public.sprints(owner_id) where closed_at is null;
create index sprints_history on public.sprints(owner_id, starts_on desc, id);
alter table public.sprints enable row level security;
create policy sprints_select on public.sprints for select to authenticated using
  (owner_id = (select auth.uid()) and (select public.is_authorized()));
create policy sprints_insert on public.sprints for insert to authenticated with check
  (owner_id = (select auth.uid()) and (select public.is_authorized()));
create policy sprints_update on public.sprints for update to authenticated using
  (owner_id = (select auth.uid()) and (select public.is_authorized())) with check
  (owner_id = (select auth.uid()) and (select public.is_authorized()));
grant select, insert, update on public.sprints to authenticated;
revoke delete, truncate, references, trigger on public.sprints from authenticated;
revoke all on public.sprints from anon;

create function public.guard_sprint() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.closed_at is not null then raise exception 'Uno Sprint nuovo deve essere attivo'; end if;
    if new.closed_metrics is not null then raise exception 'Le metriche finali sono disponibili dopo la chiusura'; end if;
  else
    if new.owner_id <> old.owner_id then raise exception 'Il proprietario non può cambiare'; end if;
    if old.closed_at is not null and new is distinct from old then
      raise exception 'Uno Sprint chiuso non può essere modificato';
    end if;
    if new.closed_at is distinct from old.closed_at and current_user = 'authenticated' then
      raise exception 'Usa la chiusura Sprint per terminare lo Sprint';
    end if;
    if new.closed_metrics is distinct from old.closed_metrics and current_user = 'authenticated' then
      raise exception 'Le metriche finali sono gestite dalla chiusura Sprint';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger guard_sprint before insert or update on public.sprints
for each row execute function public.guard_sprint();
