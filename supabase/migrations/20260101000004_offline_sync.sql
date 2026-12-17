-- Increment 3: additive revisions, durable receipts and draft Sprints.
-- Apply only after 00003. Existing activities, sessions and closed snapshots stay intact.
alter table public.activities add column sync_version bigint not null default 1;
alter table public.sprints add column sync_version bigint not null default 1;
alter table public.sprints add column lifecycle_state text not null default 'active'
  check (lifecycle_state in ('active','draft','closed'));
alter table public.sprints disable trigger guard_sprint;
update public.sprints set lifecycle_state='closed' where closed_at is not null;
alter table public.sprints enable trigger guard_sprint;
alter table public.sprints add constraint sprint_lifecycle_consistent check
  ((lifecycle_state = 'closed') = (closed_at is not null));
drop index public.sprints_one_active_per_owner;
create unique index sprints_one_active_per_owner on public.sprints(owner_id)
  where lifecycle_state='active';

create function public.bump_activity_sync_version() returns trigger language plpgsql
set search_path = '' as $$
begin
  new.sync_version := old.sync_version + 1;
  return new;
end;
$$;
create trigger bump_activity_sync_version before update on public.activities
  for each row execute function public.bump_activity_sync_version();

create function public.bump_sprint_sync_version() returns trigger language plpgsql
set search_path = '' as $$
begin
  new.sync_version := old.sync_version + 1;
  if new.closed_at is not null then new.lifecycle_state := 'closed'; end if;
  return new;
end;
$$;
create trigger bump_sprint_sync_version before update on public.sprints
  for each row execute function public.bump_sprint_sync_version();

create function public.guard_sprint_lifecycle() returns trigger language plpgsql
set search_path = '' as $$
begin
  if current_user = 'authenticated' and
    ((tg_op='INSERT' and new.lifecycle_state <> 'active') or
     (tg_op='UPDATE' and new.lifecycle_state is distinct from old.lifecycle_state)) then
    raise exception 'Usa le operazioni protette per lo stato dello Sprint';
  end if;
  if tg_op='UPDATE' and old.lifecycle_state='draft' and new.closed_at is not null then
    raise exception 'Attiva lo Sprint Draft prima di chiuderlo';
  end if;
  return new;
end;
$$;
create trigger guard_sprint_lifecycle before insert or update on public.sprints
  for each row execute function public.guard_sprint_lifecycle();

create function public.bump_sprint_link_version() returns trigger language plpgsql
security definer set search_path = '' as $$
begin
  if tg_op in ('INSERT','DELETE') then
    update public.sprints set sync_version=sync_version
      where id = case when tg_op='INSERT' then new.sprint_id else old.sprint_id end;
  end if;
  return null;
end;
$$;
create trigger bump_sprint_link_version after insert or delete on public.sprint_activities
  for each row execute function public.bump_sprint_link_version();

create table public.sync_receipts (
  owner_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null,
  request_fingerprint text not null,
  result jsonb not null,
  applied_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, operation_id)
);
alter table public.sync_receipts enable row level security;
create policy sync_receipts_select on public.sync_receipts for select to authenticated using
  (owner_id = (select auth.uid()) and (select public.is_authorized()));
grant select on public.sync_receipts to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.sync_receipts from authenticated;
revoke all on public.sync_receipts from anon;

create table public.sync_resolution_audit (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null,
  conflict_kind text not null,
  original_local jsonb not null,
  original_remote jsonb not null,
  resolution jsonb not null,
  resolved_at timestamptz not null default clock_timestamp(),
  unique(owner_id, operation_id)
);
alter table public.sync_resolution_audit enable row level security;
create policy sync_resolution_audit_select on public.sync_resolution_audit for select to authenticated using
  (owner_id = (select auth.uid()) and (select public.is_authorized()));
grant select on public.sync_resolution_audit to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.sync_resolution_audit from authenticated;
revoke all on public.sync_resolution_audit from anon;

-- The client submits stable operation IDs. A receipt is committed in the same
-- transaction as the mutation, so a lost HTTP response can be retried safely.
create function public.apply_offline_operation(
  p_operation_id uuid, p_kind text, p_data jsonb, p_expected jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := (select auth.uid());
  v_receipt jsonb;
  v_receipt_fingerprint text;
  v_fingerprint text := md5(p_kind || p_data::text || p_expected::text);
  v_result jsonb := jsonb_build_object('status','applied');
  v_activity public.activities%rowtype;
  v_sprint public.sprints%rowtype;
  v_fields jsonb := coalesce(p_data->'fields','{}'::jsonb);
  v_key text;
  v_field_conflicts jsonb := '{}'::jsonb;
  v_actual_order jsonb;
  v_ids uuid[];
  v_current public.activities%rowtype;
  v_open public.time_sessions%rowtype;
  v_at timestamptz;
  v_new_sprint uuid;
  v_metrics jsonb;
  v_snapshot jsonb;
  v_remote_session public.time_sessions%rowtype;
  v_local_session jsonb;
  v_now timestamptz;
  v_remote_end timestamptz;
  v_local_start timestamptz;
  v_local_end timestamptz;
  v_overlap_start timestamptz;
  v_overlap_end timestamptz;
  v_cut timestamptz;
  v_segments jsonb;
  v_segment jsonb;
  v_allocation text;
  v_keep uuid;
  v_local_activity public.activities%rowtype;
  v_remote_used boolean := false;
  v_local_used boolean := false;
  v_insert_id uuid;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  if p_operation_id is null or p_kind is null or p_data is null then raise exception 'Operazione non valida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text, 0));
  select result, request_fingerprint into v_receipt, v_receipt_fingerprint from public.sync_receipts
    where owner_id=v_owner and operation_id=p_operation_id;
  if found then
    if v_receipt_fingerprint <> v_fingerprint then raise exception 'ID operazione riutilizzato con dati diversi'; end if;
    return v_receipt;
  end if;

  if p_kind = 'resolution_discard' then
    if not (p_data ? 'resolution') then raise exception 'Risoluzione non valida'; end if;

  elsif p_kind = 'activity_create' then
    if exists (select 1 from public.activities where id=(p_data->>'id')::uuid) then
      return jsonb_build_object('status','conflict','reason','activity_exists');
    end if;
    insert into public.activities(id,owner_id,title,description,type,parent_id,priority,rank,
      status,estimate_points,estimate_minutes,due_date)
    values ((p_data->>'id')::uuid,v_owner,v_fields->>'title',coalesce(v_fields->>'description',''),
      v_fields->>'type',(v_fields->>'parent_id')::uuid,coalesce(v_fields->>'priority','none'),0,
      'todo',(v_fields->>'estimate_points')::numeric,(v_fields->>'estimate_minutes')::integer,
      (v_fields->>'due_date')::date);

  elsif p_kind = 'activity_update' then
    select * into v_activity from public.activities where id=(p_data->>'id')::uuid and owner_id=v_owner for update;
    if not found or v_activity.archived_at is not null then
      return jsonb_build_object('status','conflict','reason','activity_unavailable','remote',to_jsonb(v_activity));
    end if;
    for v_key in select jsonb_object_keys(v_fields) loop
      if v_key not in ('title','description','type','parent_id','priority','estimate_points','estimate_minutes','due_date')
        or not (p_expected->'fields' ? v_key) then raise exception 'Campo attività non valido: %', v_key; end if;
      if (to_jsonb(v_activity)->v_key) is distinct from (p_expected->'fields'->v_key)
        and (to_jsonb(v_activity)->v_key) is distinct from (v_fields->v_key) then
        v_field_conflicts := v_field_conflicts || jsonb_build_object(v_key,jsonb_build_object(
          'base',p_expected->'fields'->v_key,'local',v_fields->v_key,'remote',to_jsonb(v_activity)->v_key));
      end if;
    end loop;
    if v_field_conflicts <> '{}'::jsonb then
      return jsonb_build_object('status','conflict','reason','field_conflict',
        'fields',v_field_conflicts,'remote',to_jsonb(v_activity));
    end if;
    if ((v_fields ? 'type' and v_fields->>'type' is distinct from v_activity.type)
      or (v_fields ? 'parent_id' and (v_fields->>'parent_id')::uuid is distinct from v_activity.parent_id))
      and (exists (select 1 from public.sprint_activities where activity_id=v_activity.id)
        or exists (select 1 from public.time_sessions where activity_id=v_activity.id)) then
      return jsonb_build_object('status','conflict','reason','activity_relationship_locked','remote',to_jsonb(v_activity));
    end if;
    if exists (select 1 from public.sprint_activities sa join public.sprints s on s.id=sa.sprint_id
      where sa.activity_id=v_activity.id and s.lifecycle_state in ('active','draft'))
      and ((v_fields ? 'estimate_points' and v_activity.type='story' and v_fields->'estimate_points'='null'::jsonb)
        or (v_fields ? 'estimate_minutes' and v_activity.type<>'story' and v_fields->'estimate_minutes'='null'::jsonb)) then
      return jsonb_build_object('status','conflict','reason','planned_estimate_required','remote',to_jsonb(v_activity));
    end if;
    if v_fields <> '{}'::jsonb then
    update public.activities set
      title = case when v_fields ? 'title' then v_fields->>'title' else title end,
      description = case when v_fields ? 'description' then v_fields->>'description' else description end,
      type = case when v_fields ? 'type' then v_fields->>'type' else type end,
      parent_id = case when v_fields ? 'parent_id' then (v_fields->>'parent_id')::uuid else parent_id end,
      priority = case when v_fields ? 'priority' then v_fields->>'priority' else priority end,
      estimate_points = case when v_fields ? 'estimate_points' then (v_fields->>'estimate_points')::numeric else estimate_points end,
      estimate_minutes = case when v_fields ? 'estimate_minutes' then (v_fields->>'estimate_minutes')::integer else estimate_minutes end,
      due_date = case when v_fields ? 'due_date' then (v_fields->>'due_date')::date else due_date end
    where id=v_activity.id;
    end if;

  elsif p_kind = 'activity_archive' then
    select * into v_activity from public.activities where id=(p_data->>'id')::uuid and owner_id=v_owner for update;
    if not found or v_activity.sync_version <> (p_expected->>'version')::bigint then
      return jsonb_build_object('status','conflict','reason','activity_changed','remote',to_jsonb(v_activity));
    end if;
    perform public.archive_activity(v_activity.id);

  elsif p_kind = 'activity_reorder' then
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'version',sync_version) order by rank,id),'[]'::jsonb)
      into v_actual_order from public.activities where owner_id=v_owner and priority=p_data->>'priority' and archived_at is null;
    if v_actual_order is distinct from p_expected->'order' then
      return jsonb_build_object('status','conflict','reason','order_changed','remote',v_actual_order);
    end if;
    select array_agg(value::uuid order by ordinal) into v_ids
      from jsonb_array_elements_text(p_data->'ids') with ordinality as x(value,ordinal);
    perform public.reorder_activities(p_data->>'priority',coalesce(v_ids,array[]::uuid[]));

  elsif p_kind = 'sprint_create' then
    select * into v_sprint from public.sprints where owner_id=v_owner and lifecycle_state='active';
    if found then return jsonb_build_object('status','conflict','reason','active_sprint_exists','remote',to_jsonb(v_sprint)); end if;
    if exists (select 1 from public.sprints where id=(p_data->>'id')::uuid) then
      return jsonb_build_object('status','conflict','reason','sprint_exists');
    end if;
    insert into public.sprints(id,owner_id,starts_on,ends_on,goal,capacity_minutes,capacity_sp)
    values ((p_data->>'id')::uuid,v_owner,(v_fields->>'starts_on')::date,(v_fields->>'ends_on')::date,
      v_fields->>'goal',(v_fields->>'capacity_minutes')::integer,(v_fields->>'capacity_sp')::numeric);

  elsif p_kind in ('sprint_create_draft','sprint_choose_active') then
    if exists (select 1 from public.sprints where id=(p_data->>'id')::uuid) then
      return jsonb_build_object('status','conflict','reason','sprint_exists');
    end if;
    if p_kind='sprint_choose_active' then
      select * into v_sprint from public.sprints where owner_id=v_owner and lifecycle_state='active' for update;
      if not found or v_sprint.id <> (p_expected->>'remote_id')::uuid
        or v_sprint.sync_version <> (p_expected->>'remote_version')::bigint then
        return jsonb_build_object('status','conflict','reason','active_sprint_changed','remote',to_jsonb(v_sprint));
      end if;
      if exists (select 1 from public.time_sessions where owner_id=v_owner and sprint_id=v_sprint.id and ended_at is null) then
        return jsonb_build_object('status','conflict','reason','active_sprint_has_timer','remote',to_jsonb(v_sprint));
      end if;
      update public.sprints set lifecycle_state='draft' where id=v_sprint.id;
    end if;
    insert into public.sprints(id,owner_id,starts_on,ends_on,goal,capacity_minutes,capacity_sp,lifecycle_state)
      values ((p_data->>'id')::uuid,v_owner,(v_fields->>'starts_on')::date,(v_fields->>'ends_on')::date,
        v_fields->>'goal',(v_fields->>'capacity_minutes')::integer,(v_fields->>'capacity_sp')::numeric,
        case when p_kind='sprint_create_draft' then 'draft' else 'active' end);

  elsif p_kind = 'sprint_add_draft' then
    select * into v_sprint from public.sprints where id=(p_data->>'sprint_id')::uuid and owner_id=v_owner for update;
    select * into v_activity from public.activities where id=(p_data->>'activity_id')::uuid and owner_id=v_owner for update;
    if v_sprint.id is null or v_sprint.lifecycle_state <> 'draft' or v_activity.id is null
      or v_sprint.sync_version <> (p_expected->>'sprint_version')::bigint
      or v_activity.sync_version <> (p_expected->>'activity_version')::bigint then
      return jsonb_build_object('status','conflict','reason','draft_planning_changed');
    end if;
    if v_activity.archived_at is not null or v_activity.status='in_progress' or
      (v_activity.type='story' and v_activity.estimate_points is null) or
      (v_activity.type<>'story' and v_activity.estimate_minutes is null) or
      (v_activity.type='subtask' and not exists
        (select 1 from public.sprint_activities where sprint_id=v_sprint.id and activity_id=v_activity.parent_id)) then
      return jsonb_build_object('status','conflict','reason','draft_activity_invalid');
    end if;
    insert into public.sprint_activities(sprint_id,activity_id,owner_id)
      values (v_sprint.id,v_activity.id,v_owner);

  elsif p_kind = 'sprint_activate_draft' then
    select * into v_sprint from public.sprints where id=(p_data->>'id')::uuid and owner_id=v_owner for update;
    if v_sprint.id is null or v_sprint.lifecycle_state <> 'draft' or
      v_sprint.sync_version <> (p_expected->>'version')::bigint or
      exists (select 1 from public.sprints where owner_id=v_owner and lifecycle_state='active') then
      return jsonb_build_object('status','conflict','reason','draft_activation_blocked','remote',to_jsonb(v_sprint));
    end if;
    update public.sprints set lifecycle_state='active' where id=v_sprint.id;

  elsif p_kind = 'sprint_update' then
    select * into v_sprint from public.sprints where id=(p_data->>'id')::uuid and owner_id=v_owner for update;
    if not found or v_sprint.lifecycle_state <> 'active' or v_sprint.sync_version <> (p_expected->>'version')::bigint then
      return jsonb_build_object('status','conflict','reason','sprint_changed','remote',to_jsonb(v_sprint));
    end if;
    update public.sprints set starts_on=(v_fields->>'starts_on')::date,
      ends_on=(v_fields->>'ends_on')::date, goal=v_fields->>'goal',
      capacity_minutes=(v_fields->>'capacity_minutes')::integer,
      capacity_sp=(v_fields->>'capacity_sp')::numeric where id=v_sprint.id;

  elsif p_kind in ('sprint_add','sprint_remove') then
    select * into v_sprint from public.sprints where id=(p_data->>'sprint_id')::uuid and owner_id=v_owner for update;
    select * into v_activity from public.activities where id=(p_data->>'activity_id')::uuid and owner_id=v_owner for update;
    if v_sprint.id is null or v_activity.id is null or v_sprint.sync_version <> (p_expected->>'sprint_version')::bigint
      or v_activity.sync_version <> (p_expected->>'activity_version')::bigint then
      return jsonb_build_object('status','conflict','reason','planning_changed',
        'remote',jsonb_build_object('sprint',to_jsonb(v_sprint),'activity',to_jsonb(v_activity)));
    end if;
    if p_kind='sprint_add' then
      perform public.add_sprint_activity(v_sprint.id,v_activity.id);
    else
      perform public.remove_sprint_activity(v_sprint.id,v_activity.id);
    end if;

  elsif p_kind = 'transition' then
    select * into v_activity from public.activities where id=(p_data->>'activity_id')::uuid and owner_id=v_owner
      and archived_at is null for update;
    if not found or v_activity.sync_version <> (p_expected->>'target_version')::bigint then
      return jsonb_build_object('status','conflict','reason','activity_changed','remote',to_jsonb(v_activity));
    end if;
    if p_data->>'status' not in ('todo','in_progress','blocked','done') or v_activity.legacy_wip then
      raise exception 'Transizione non valida';
    end if;
    select * into v_current from public.activities where owner_id=v_owner and status='in_progress'
      and not legacy_wip for update;
    select * into v_open from public.time_sessions where owner_id=v_owner and ended_at is null for update;
    if (p_data->>'status')='in_progress' or v_activity.status='in_progress' then
      if v_current.id is distinct from (p_expected->>'current_id')::uuid
        or v_open.id is distinct from (p_expected->>'current_session_id')::uuid then
        return jsonb_build_object('status','conflict','reason','wip_changed',
          'remote',jsonb_build_object('activity',to_jsonb(v_current),'session',to_jsonb(v_open)));
      end if;
    end if;
    if exists (select 1 from public.activities where owner_id=v_owner and legacy_wip) then
      return jsonb_build_object('status','conflict','reason','legacy_wip');
    end if;
    v_at := (p_data->>'at')::timestamptz;
    if v_at is null or v_at > clock_timestamp()+interval '5 minutes'
      or (v_open.id is not null and v_at < v_open.started_at) then
      return jsonb_build_object('status','conflict','reason','invalid_time','remote',to_jsonb(v_open));
    end if;
    if (p_data->>'status')='in_progress' then
      select s.id into v_new_sprint from public.sprints s join public.sprint_activities sa
        on sa.sprint_id=s.id and sa.activity_id=v_activity.id
        where s.owner_id=v_owner and s.lifecycle_state='active';
      if v_new_sprint is distinct from (p_expected->>'sprint_id')::uuid then
        return jsonb_build_object('status','conflict','reason','sprint_membership_changed');
      end if;
      if exists (select 1 from public.time_sessions where owner_id=v_owner
        and id is distinct from v_open.id
        and tstzrange(started_at,coalesce(ended_at,'infinity'::timestamptz),'[)')
          && tstzrange(v_at,'infinity'::timestamptz,'[)')) then
        return jsonb_build_object('status','conflict','reason','session_overlap',
          'current_id',v_current.id,
          'remote',(select coalesce(jsonb_agg(to_jsonb(ts)),'[]'::jsonb) from public.time_sessions ts
            where ts.owner_id=v_owner and ts.id is distinct from v_open.id
              and (ts.ended_at is null or ts.ended_at > v_at)));
      end if;
    end if;
    if v_activity.status='in_progress' or (p_data->>'status')='in_progress' then
      if v_open.id is not null then
        update public.time_sessions set ended_at=v_at where id=v_open.id;
      end if;
    end if;
    if (p_data->>'status')='in_progress' then
      if v_current.id is not null and v_current.id <> v_activity.id then
        update public.activities set status='todo' where id=v_current.id;
      end if;
      update public.activities set status='in_progress' where id=v_activity.id;
      insert into public.time_sessions(id,owner_id,activity_id,sprint_id,started_at)
        values ((p_data->>'new_session_id')::uuid,v_owner,v_activity.id,v_new_sprint,v_at);
    else
      update public.activities set status=p_data->>'status' where id=v_activity.id;
    end if;

  elsif p_kind = 'session_reconcile' then
    -- Reconcile exactly two evidenced sessions. The server recomputes every
    -- segment and refuses stale originals, further overlaps and clock errors.
    select * into v_remote_session from public.time_sessions
      where id=(p_data->>'remote_session_id')::uuid and owner_id=v_owner for update;
    v_local_session := p_data->'local_session';
    if v_remote_session.id is null or to_jsonb(v_remote_session) is distinct from p_expected->'remote_session' then
      return jsonb_build_object('status','conflict','reason','session_changed','remote',to_jsonb(v_remote_session));
    end if;
    select * into v_local_activity from public.activities
      where id=(v_local_session->>'activity_id')::uuid and owner_id=v_owner for update;
    if not found or v_local_session->>'owner_id' <> v_owner::text or
      v_local_activity.id = v_remote_session.activity_id or
      (v_local_session->>'sprint_id')::uuid is not null and not exists
        (select 1 from public.sprints s join public.sprint_activities sa on sa.sprint_id=s.id
          where s.id=(v_local_session->>'sprint_id')::uuid and s.owner_id=v_owner
            and sa.activity_id=v_local_activity.id) then
      raise exception 'Sessione locale non valida';
    end if;
    if exists (select 1 from public.time_sessions where id=(v_local_session->>'id')::uuid) then
      return jsonb_build_object('status','conflict','reason','session_id_exists');
    end if;
    select * into v_current from public.activities where owner_id=v_owner and status='in_progress'
      and not legacy_wip for update;
    if v_current.id is distinct from (p_expected->>'current_id')::uuid then
      return jsonb_build_object('status','conflict','reason','wip_changed','remote',to_jsonb(v_current));
    end if;
    if exists (select 1 from public.time_sessions where owner_id=v_owner and ended_at is null
      and id <> v_remote_session.id) then
      return jsonb_build_object('status','conflict','reason','another_open_session');
    end if;
    v_now := clock_timestamp();
    v_remote_end := coalesce(v_remote_session.ended_at,v_now);
    v_local_start := (v_local_session->>'started_at')::timestamptz;
    v_local_end := coalesce((v_local_session->>'ended_at')::timestamptz,v_now);
    if v_local_start is null or v_local_end < v_local_start or v_remote_end < v_remote_session.started_at
      or v_local_start > v_now+interval '5 minutes' or v_local_end > v_now+interval '5 minutes' then
      return jsonb_build_object('status','conflict','reason','invalid_time');
    end if;
    v_overlap_start := greatest(v_remote_session.started_at,v_local_start);
    v_overlap_end := least(v_remote_end,v_local_end);
    if v_overlap_end <= v_overlap_start then
      return jsonb_build_object('status','conflict','reason','overlap_changed');
    end if;
    v_allocation := p_data->>'allocation';
    if v_allocation not in ('remote','local','split_remote_first','split_local_first') then
      raise exception 'Scelta sovrapposizione non valida';
    end if;
    if v_allocation like 'split_%' then
      v_cut := (p_data->>'cut_at')::timestamptz;
      if v_cut is null or v_cut <= v_overlap_start or v_cut >= v_overlap_end then
        return jsonb_build_object('status','conflict','reason','invalid_split');
      end if;
    end if;
    v_keep := (p_data->>'keep_activity_id')::uuid;
    if v_remote_session.ended_at is null and v_local_session->>'ended_at' is null then
      if v_keep not in (v_remote_session.activity_id,v_local_activity.id) or v_keep is null then
        return jsonb_build_object('status','conflict','reason','choose_active_activity');
      end if;
    elsif v_remote_session.ended_at is null then
      if v_keep is distinct from v_remote_session.activity_id then return jsonb_build_object('status','conflict','reason','invalid_active_choice'); end if;
    elsif v_local_session->>'ended_at' is null then
      if v_keep is distinct from v_local_activity.id then return jsonb_build_object('status','conflict','reason','invalid_active_choice'); end if;
    elsif v_keep is not null then
      return jsonb_build_object('status','conflict','reason','invalid_active_choice');
    end if;
    v_segments := '[]'::jsonb;
    if v_remote_session.started_at < v_overlap_start then
      v_segments := v_segments || jsonb_build_array(jsonb_build_object('source','remote','from',v_remote_session.started_at,'to',v_overlap_start));
    end if;
    if v_local_start < v_overlap_start then
      v_segments := v_segments || jsonb_build_array(jsonb_build_object('source','local','from',v_local_start,'to',v_overlap_start));
    end if;
    if v_allocation='remote' then
      v_segments := v_segments || jsonb_build_array(jsonb_build_object('source','remote','from',v_overlap_start,'to',v_overlap_end));
    elsif v_allocation='local' then
      v_segments := v_segments || jsonb_build_array(jsonb_build_object('source','local','from',v_overlap_start,'to',v_overlap_end));
    elsif v_allocation='split_remote_first' then
      v_segments := v_segments || jsonb_build_array(
        jsonb_build_object('source','remote','from',v_overlap_start,'to',v_cut),
        jsonb_build_object('source','local','from',v_cut,'to',v_overlap_end));
    else
      v_segments := v_segments || jsonb_build_array(
        jsonb_build_object('source','local','from',v_overlap_start,'to',v_cut),
        jsonb_build_object('source','remote','from',v_cut,'to',v_overlap_end));
    end if;
    if v_remote_end > v_overlap_end then
      v_segments := v_segments || jsonb_build_array(jsonb_build_object('source','remote','from',v_overlap_end,'to',v_remote_end));
    end if;
    if v_local_end > v_overlap_end then
      v_segments := v_segments || jsonb_build_array(jsonb_build_object('source','local','from',v_overlap_end,'to',v_local_end));
    end if;
    for v_segment in select value from jsonb_array_elements(v_segments) loop
      if exists (select 1 from public.time_sessions ts where ts.owner_id=v_owner
        and ts.id <> v_remote_session.id and tstzrange(ts.started_at,coalesce(ts.ended_at,'infinity'::timestamptz),'[)')
          && tstzrange((v_segment->>'from')::timestamptz,(v_segment->>'to')::timestamptz,'[)')) then
        return jsonb_build_object('status','conflict','reason','other_session_overlap','remote',v_segment);
      end if;
    end loop;
    delete from public.time_sessions where id=v_remote_session.id;
    for v_segment in select value from jsonb_array_elements(v_segments) order by (value->>'from')::timestamptz loop
      if v_segment->>'source'='remote' then
        v_insert_id := case when v_remote_used then gen_random_uuid() else v_remote_session.id end;
        v_remote_used := true;
        insert into public.time_sessions(id,owner_id,activity_id,sprint_id,started_at,ended_at)
          values (v_insert_id,v_owner,v_remote_session.activity_id,v_remote_session.sprint_id,
            (v_segment->>'from')::timestamptz,(v_segment->>'to')::timestamptz);
      else
        v_insert_id := case when v_local_used then gen_random_uuid() else (v_local_session->>'id')::uuid end;
        v_local_used := true;
        insert into public.time_sessions(id,owner_id,activity_id,sprint_id,started_at,ended_at)
          values (v_insert_id,v_owner,v_local_activity.id,(v_local_session->>'sprint_id')::uuid,
            (v_segment->>'from')::timestamptz,(v_segment->>'to')::timestamptz);
      end if;
    end loop;
    if v_keep is not null then
      insert into public.time_sessions(owner_id,activity_id,sprint_id,started_at)
        values (v_owner,v_keep,case when v_keep=v_remote_session.activity_id then v_remote_session.sprint_id
          else (v_local_session->>'sprint_id')::uuid end,v_now);
    end if;
    if v_remote_session.activity_id <> v_keep then
      update public.activities set status='todo' where id=v_remote_session.activity_id and status='in_progress';
    end if;
    if v_local_activity.id = v_keep then
      update public.activities set status='in_progress' where id=v_local_activity.id and status <> 'in_progress';
    elsif v_keep is null then
      update public.activities set status=coalesce(p_data->>'stop_status','todo')
        where id=v_local_activity.id and status <> coalesce(p_data->>'stop_status','todo');
    end if;
    -- Reconciled historical time changes only the relevant actual-time metric.
    update public.sprints s set closed_metrics=jsonb_set(s.closed_metrics,'{actual_seconds}',
      to_jsonb(coalesce((select sum(extract(epoch from ts.ended_at-ts.started_at))
        from public.time_sessions ts where ts.sprint_id=s.id),0)))
      where s.id in (v_remote_session.sprint_id,(v_local_session->>'sprint_id')::uuid)
        and s.lifecycle_state='closed';
    insert into public.sync_resolution_audit(owner_id,operation_id,conflict_kind,original_local,original_remote,resolution)
      values (v_owner,p_operation_id,'session_overlap',v_local_session,to_jsonb(v_remote_session),
        jsonb_build_object('allocation',v_allocation,'cut_at',v_cut,'keep_activity_id',v_keep,
          'segments',v_segments,'decided_at',v_now));
    v_result := jsonb_build_object('status','applied','segments',v_segments);

  elsif p_kind = 'sprint_close' then
    select * into v_sprint from public.sprints where id=(p_data->>'id')::uuid and owner_id=v_owner for update;
    if not found or v_sprint.lifecycle_state <> 'active' or v_sprint.sync_version <> (p_expected->>'version')::bigint then
      return jsonb_build_object('status','conflict','reason','sprint_changed','remote',to_jsonb(v_sprint));
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('id',sa.activity_id,'version',a.sync_version)
      order by sa.activity_id),'[]'::jsonb) into v_snapshot
      from public.sprint_activities sa join public.activities a on a.id=sa.activity_id
      where sa.sprint_id=v_sprint.id;
    if v_snapshot is distinct from p_expected->'activities' then
      return jsonb_build_object('status','conflict','reason','sprint_contents_changed','remote',v_snapshot);
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('id',id,
      'started_ms',floor(extract(epoch from started_at)*1000)::bigint,
      'ended_ms',case when ended_at is null then null else floor(extract(epoch from ended_at)*1000)::bigint end)
      order by id),'[]'::jsonb) into v_snapshot
      from public.time_sessions where sprint_id=v_sprint.id and owner_id=v_owner;
    if v_snapshot is distinct from p_expected->'sessions' then
      return jsonb_build_object('status','conflict','reason','sprint_sessions_changed','remote',v_snapshot);
    end if;
    v_at := (p_data->>'at')::timestamptz;
    if v_at is null or v_at > clock_timestamp()+interval '5 minutes' or exists (
      select 1 from public.time_sessions where sprint_id=v_sprint.id
        and (started_at > v_at or ended_at > v_at)
    ) then return jsonb_build_object('status','conflict','reason','invalid_time'); end if;
    update public.activities set status='todo' where id in
      (select activity_id from public.time_sessions where owner_id=v_owner and sprint_id=v_sprint.id and ended_at is null);
    update public.time_sessions set ended_at=v_at where owner_id=v_owner and sprint_id=v_sprint.id and ended_at is null;
    update public.sprint_activities sa set closed_snapshot=jsonb_build_object(
      'title',a.title,'type',a.type,'parent_id',a.parent_id,'priority',a.priority,'rank',a.rank,
      'status',a.status,'estimate_points',a.estimate_points,'estimate_minutes',a.estimate_minutes,
      'archived_at',a.archived_at
    ) from public.activities a where sa.sprint_id=v_sprint.id and sa.activity_id=a.id;
    select jsonb_build_object(
      'capacity_minutes',s.capacity_minutes,'capacity_sp',s.capacity_sp,
      'actual_seconds',coalesce((select sum(extract(epoch from ts.ended_at-ts.started_at))
        from public.time_sessions ts where ts.sprint_id=s.id),0),
      'independent_task_estimate_minutes',coalesce((select sum(a.estimate_minutes)
        from public.sprint_activities sa join public.activities a on a.id=sa.activity_id
        where sa.sprint_id=s.id and a.type='task'),0),
      'planned_sp',coalesce((select sum(a.estimate_points)
        from public.sprint_activities sa join public.activities a on a.id=sa.activity_id
        where sa.sprint_id=s.id and a.type='story'),0),
      'completed_sp',coalesce((select sum(a.estimate_points)
        from public.sprint_activities sa join public.activities a on a.id=sa.activity_id
        where sa.sprint_id=s.id and a.type='story' and a.status='done'),0),
      'total_count',(select count(*) from public.sprint_activities where sprint_id=s.id),
      'completed_count',(select count(*) from public.sprint_activities sa join public.activities a on a.id=sa.activity_id
        where sa.sprint_id=s.id and a.status='done')
    ) into v_metrics from public.sprints s where s.id=v_sprint.id;
    update public.sprints set closed_at=v_at,closed_metrics=v_metrics where id=v_sprint.id;

  else
    raise exception 'Tipo di operazione non valido';
  end if;

  if p_data ? 'resolution' and p_kind <> 'session_reconcile' then
    insert into public.sync_resolution_audit(owner_id,operation_id,conflict_kind,
      original_local,original_remote,resolution)
    values (v_owner,p_operation_id,coalesce(p_data->'resolution'->>'kind',p_kind),
      coalesce(p_data->'resolution'->'local','{}'::jsonb),
      coalesce(p_data->'resolution'->'remote','{}'::jsonb),
      p_data->'resolution'->'choice');
  end if;
  insert into public.sync_receipts(owner_id,operation_id,request_fingerprint,result)
    values (v_owner,p_operation_id,v_fingerprint,v_result);
  return v_result;
end;
$$;
revoke all on function public.apply_offline_operation(uuid,text,jsonb,jsonb) from public;
grant execute on function public.apply_offline_operation(uuid,text,jsonb,jsonb) to authenticated;

-- Approved reconciliation may correct only actual_seconds of a closed Sprint;
-- all other closed history remains immutable, including direct authenticated writes.
create or replace function public.guard_sprint() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.closed_at is not null or new.closed_metrics is not null then
      raise exception 'Uno Sprint nuovo deve essere attivo o Draft';
    end if;
  else
    if new.owner_id <> old.owner_id then raise exception 'Il proprietario non può cambiare'; end if;
    if old.closed_at is not null and new is distinct from old then
      if current_user = 'authenticated' or
        (to_jsonb(new)-'closed_metrics'-'updated_at'-'sync_version')
          is distinct from (to_jsonb(old)-'closed_metrics'-'updated_at'-'sync_version') or
        (new.closed_metrics-'actual_seconds') is distinct from (old.closed_metrics-'actual_seconds') then
        raise exception 'Uno Sprint chiuso non può essere modificato';
      end if;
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

-- Inc2 RPCs remain callable; recognize Draft as distinct from Active.
create or replace function public.add_sprint_activity(p_sprint_id uuid, p_activity_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := (select auth.uid()); v_sprint public.sprints%rowtype; v_activity public.activities%rowtype;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text, 0));
  select * into v_sprint from public.sprints where id = p_sprint_id and owner_id = v_owner and lifecycle_state='active' for update;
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

create or replace function public.remove_sprint_activity(p_sprint_id uuid, p_activity_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := (select auth.uid()); v_activity public.activities%rowtype;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text, 0));
  if not exists (select 1 from public.sprints where id = p_sprint_id and owner_id = v_owner and lifecycle_state='active') then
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

create or replace function public.transition_activity(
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
      where s.owner_id = v_owner and s.lifecycle_state='active';
    insert into public.time_sessions(owner_id, activity_id, sprint_id, started_at)
      values (v_owner, p_activity_id, v_sprint_id, v_now);
  end if;
  return jsonb_build_object('changed', true);
end;
$$;

create or replace function public.regularize_legacy_wip(p_resume_id uuid default null) returns void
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
      where s.owner_id = v_owner and s.lifecycle_state='active' and sa.activity_id = p_resume_id;
    insert into public.time_sessions(owner_id, activity_id, sprint_id, started_at)
      values (v_owner, p_resume_id, v_sprint_id, v_now);
  end if;
end;
$$;

create or replace function public.close_sprint(p_sprint_id uuid, p_confirm_stop boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := (select auth.uid()); v_now timestamptz; v_count integer; v_metrics jsonb;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text, 0));
  if not exists (select 1 from public.sprints where id = p_sprint_id and owner_id = v_owner and lifecycle_state='active' for update) then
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
