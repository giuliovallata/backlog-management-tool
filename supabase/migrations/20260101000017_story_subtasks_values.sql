-- 0.2.9: same-transaction membership and the single qualitative Values root.
-- No deletion or change to closed Sprint snapshots, timers or KR measurements.
alter table public.strategic_nodes drop constraint strategic_nodes_kind_check;
alter table public.strategic_nodes add constraint strategic_nodes_kind_check
  check (kind in ('values','vision','annual','objective','kr'));
alter table public.strategic_nodes drop constraint strategic_shape;
alter table public.strategic_nodes add constraint strategic_shape check (
  (kind='values' and parent_id is null and year is null and quarter is null
    and metric is null and unit is null and baseline is null and target is null and current_value is null)
  or (kind='vision' and year is null and quarter is null
    and metric is null and unit is null and baseline is null and target is null and current_value is null)
  or (kind='annual' and parent_id is not null and year is not null and quarter is null)
  or (kind='objective' and parent_id is not null and year is not null and quarter is not null
    and metric is null and unit is null and baseline is null and target is null and current_value is null)
  or (kind='kr' and parent_id is not null and year is not null and quarter is not null)
);
create unique index strategic_one_current_values on public.strategic_nodes(owner_id)
  where kind='values' and archived_at is null;

create or replace function public.guard_strategic_node() returns trigger language plpgsql set search_path = '' as $$
declare v_parent public.strategic_nodes%rowtype;
begin
  if tg_op='UPDATE' then
    if new.owner_id <> old.owner_id or new.id <> old.id or new.kind <> old.kind then raise exception 'Identità strategica immutabile'; end if;
    if old.archived_at is not null and new.archived_at is not null and (to_jsonb(new) - 'sync_version' - 'updated_at') is distinct from (to_jsonb(old) - 'sync_version' - 'updated_at') then
      raise exception 'Elemento archiviato in sola lettura';
    end if;
    if new.archived_at is not null and old.archived_at is null and exists
      (select 1 from public.strategic_nodes where parent_id=new.id and archived_at is null) then
      raise exception 'Archivia prima i discendenti';
    end if;
    if (new.year is distinct from old.year or new.quarter is distinct from old.quarter) and exists
      (select 1 from public.strategic_nodes where parent_id=new.id) then
      raise exception 'Modifica prima il periodo dei discendenti';
    end if;
    new.sync_version := old.sync_version+1;
  end if;
  -- Preserve the existing vision through a real owner-scoped hierarchy.
  if new.kind='vision' and new.archived_at is null and new.parent_id is null then
    select id into new.parent_id from public.strategic_nodes where owner_id=new.owner_id and kind='values' and archived_at is null;
  end if;
  if new.kind in ('values','vision') and new.due_date > (now() at time zone 'Europe/Rome')::date then
    raise exception 'Data della revisione futura';
  end if;
  if new.kind='values' and (new.title<>'Valori personali' or btrim(new.description)='' or new.due_date is null) then
    raise exception 'Definisci un unico elenco di valori e la data di revisione';
  end if;
  if new.parent_id is not null then
    select * into v_parent from public.strategic_nodes where id=new.parent_id and owner_id=new.owner_id;
    if not found or v_parent.archived_at is not null or
      (new.kind='vision' and v_parent.kind<>'values') or
      (new.kind='annual' and v_parent.kind<>'vision') or
      (new.kind='objective' and (v_parent.kind<>'annual' or new.year<>v_parent.year)) or
      (new.kind='kr' and (v_parent.kind<>'objective' or new.year<>v_parent.year or new.quarter<>v_parent.quarter)) then
      raise exception 'Gerarchia strategica non valida';
    end if;
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

-- Values creation attaches the current pre-existing Vision, without changing its text or review date.
create function public.attach_current_vision_to_values() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_before public.strategic_nodes%rowtype;
begin
  if new.kind<>'values' or new.archived_at is not null then return null; end if;
  for v_before in select * from public.strategic_nodes where owner_id=new.owner_id
    and kind='vision' and archived_at is null and parent_id is null for update
  loop
    update public.strategic_nodes set parent_id=new.id where id=v_before.id and owner_id=new.owner_id;
    insert into public.strategic_changes(owner_id,node_id,operation_id,before_data,after_data)
      select new.owner_id,n.id,gen_random_uuid(),to_jsonb(v_before),to_jsonb(n)
        from public.strategic_nodes n where n.id=v_before.id;
  end loop;
  return null;
end;
$$;
revoke all on function public.attach_current_vision_to_values() from public,anon,authenticated;
create trigger attach_current_vision_to_values after insert or update of archived_at on public.strategic_nodes
  for each row execute function public.attach_current_vision_to_values();

-- The link trigger runs for every entry path, including legacy RPCs and AI/offline.
-- It does not start timers, change status/estimates, or retroactively touch history.
create function public.include_story_subtasks() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.activities a join public.sprints s on s.id=new.sprint_id
    where a.id=new.activity_id and a.owner_id=new.owner_id and a.type='story' and a.archived_at is null
      and s.owner_id=new.owner_id and s.lifecycle_state in ('active','draft')) then
    insert into public.sprint_activities(sprint_id,activity_id,owner_id)
      select new.sprint_id,c.id,new.owner_id from public.activities c
      where c.owner_id=new.owner_id and c.type='subtask' and c.parent_id=new.activity_id and c.archived_at is null
      order by c.id on conflict(sprint_id,activity_id) do nothing;
  end if;
  return null;
end;
$$;
revoke all on function public.include_story_subtasks() from public,anon,authenticated;
create trigger include_story_subtasks after insert on public.sprint_activities
  for each row execute function public.include_story_subtasks();

create function public.include_new_subtask() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and new.type is not distinct from old.type and new.parent_id is not distinct from old.parent_id then return null; end if;
  if new.type='subtask' and new.parent_id is not null and new.archived_at is null then
    perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text,0));
    insert into public.sprint_activities(sprint_id,activity_id,owner_id)
      select s.id,new.id,new.owner_id from public.sprints s
      join public.sprint_activities sa on sa.sprint_id=s.id and sa.owner_id=new.owner_id
      join public.activities parent on parent.id=sa.activity_id and parent.owner_id=new.owner_id
      where s.owner_id=new.owner_id and s.lifecycle_state in ('active','draft')
        and parent.id=new.parent_id and parent.type='story' and parent.archived_at is null
      order by s.id on conflict(sprint_id,activity_id) do nothing;
  end if;
  return null;
end;
$$;
revoke all on function public.include_new_subtask() from public,anon,authenticated;
create trigger include_new_subtask after insert or update of type,parent_id on public.activities
  for each row execute function public.include_new_subtask();

-- Reconcile pre-existing open Sprints, never closed Sprints.
insert into public.sprint_activities(sprint_id,activity_id,owner_id)
select s.id,c.id,s.owner_id from public.sprints s
join public.sprint_activities sa on sa.sprint_id=s.id and sa.owner_id=s.owner_id
join public.activities parent on parent.id=sa.activity_id and parent.owner_id=s.owner_id
join public.activities c on c.parent_id=parent.id and c.owner_id=s.owner_id
where s.lifecycle_state in ('active','draft') and parent.type='story' and parent.archived_at is null
  and c.type='subtask' and c.archived_at is null
order by s.id,c.id on conflict(sprint_id,activity_id) do nothing;

-- Keep existing RPC signatures, ACLs and idempotency receipts.
-- Only standalone Task estimates are mandatory; Subtasks can be refined within the Sprint.
create or replace function public.guard_activity_work() returns trigger language plpgsql set search_path = '' as $$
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
      or (new.type = 'task' and new.estimate_minutes is null)) then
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
    (v_activity.type = 'task' and v_activity.estimate_minutes is null) then
    raise exception 'La stima è obbligatoria per pianificare';
  end if;
  if v_activity.type = 'subtask' and not exists (
    select 1 from public.sprint_activities where sprint_id = p_sprint_id and activity_id = v_activity.parent_id
  ) then raise exception 'Aggiungi prima la User Story allo Sprint'; end if;
  insert into public.sprint_activities(sprint_id, activity_id, owner_id)
    values (p_sprint_id, p_activity_id, v_owner) on conflict do nothing;
end;
$$;

create or replace function public.apply_offline_operation_core(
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
        or (v_fields ? 'estimate_minutes' and v_activity.type='task' and v_fields->'estimate_minutes'='null'::jsonb)) then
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
      (v_activity.type='task' and v_activity.estimate_minutes is null) or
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
create or replace function public.apply_planning_operation(p_operation_id uuid,p_kind text,p_data jsonb,p_expected jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := (select auth.uid());
  v_receipt public.sync_receipts%rowtype;
  v_draft public.sprint_planning_drafts%rowtype;
  v_sprint public.sprints%rowtype;
  v_activity public.activities%rowtype;
  v_content jsonb := p_data->'content';
  v_ids uuid[];
  v_id uuid;
  v_changes jsonb := p_data->'changes';
  v_change jsonb;
  v_plan uuid;
  v_forecast jsonb;
  v_summary jsonb;
  v_result jsonb := '{"status":"applied"}'::jsonb;
  v_fingerprint text := md5(p_kind || p_data::text || p_expected::text);
  v_previous integer;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  if p_operation_id is null or p_kind not in ('planning_save','planning_abandon','planning_activate','planning_replan')
    or p_data is null then raise exception 'Operazione Planning non valida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text,0));
  select * into v_receipt from public.sync_receipts where owner_id=v_owner and operation_id=p_operation_id;
  if found then
    if v_receipt.request_fingerprint<>v_fingerprint then raise exception 'ID operazione riutilizzato con dati diversi'; end if;
    return v_receipt.result;
  end if;
  select * into v_draft from public.sprint_planning_drafts where owner_id=v_owner for update;
  if p_kind<>'planning_replan' and coalesce(v_draft.revision,0)<>coalesce((p_expected->>'revision')::bigint,-1) then
    return jsonb_build_object('status','conflict','reason','planning_draft_changed','remote',to_jsonb(v_draft));
  end if;
  if p_kind='planning_save' then
    if jsonb_typeof(v_content)<>'object' or jsonb_typeof(v_content->'selected_ids')<>'array' or
      jsonb_typeof(v_content->'baseline')<>'object' then raise exception 'Bozza Planning non valida'; end if;
    insert into public.sprint_planning_drafts(owner_id,content) values(v_owner,v_content)
      on conflict(owner_id) do update set content=excluded.content,
      revision=public.sprint_planning_drafts.revision+1,updated_at=clock_timestamp();
  elsif p_kind='planning_abandon' then
    delete from public.sprint_planning_drafts where owner_id=v_owner;
  elsif p_kind='planning_activate' then
    if v_draft.owner_id is null or v_content is distinct from v_draft.content then
      return jsonb_build_object('status','conflict','reason','planning_draft_changed','remote',to_jsonb(v_draft)); end if;
    if v_content->'baseline' is distinct from public.planning_baseline() or
      p_expected->'baseline' is distinct from public.planning_baseline() then
      return jsonb_build_object('status','conflict','reason','planning_snapshot_changed','remote',public.planning_baseline()); end if;
    if exists(select 1 from public.sprints where owner_id=v_owner and lifecycle_state='active') then
      return jsonb_build_object('status','conflict','reason','active_sprint_exists'); end if;
    if nullif(btrim(coalesce(v_content->>'goal','')),'') is null or
      (v_content->>'starts_on')::date>(v_content->>'ends_on')::date or
      (v_content->>'capacity_minutes')::integer<0 or (v_content->>'capacity_sp')::numeric<0 or
      (v_content->>'capacity_sp')::numeric>99999.99 then
      return jsonb_build_object('status','conflict','reason','planning_values_invalid'); end if;
    select array_agg(value::uuid order by ordinal) into v_ids from
      jsonb_array_elements_text(v_content->'selected_ids') with ordinality as x(value,ordinal);
    if coalesce(cardinality(v_ids),0)<>coalesce(jsonb_array_length(v_content->'selected_ids'),0) or
      coalesce((select count(distinct x) from unnest(v_ids) x),0)<>coalesce(cardinality(v_ids),0) then
      return jsonb_build_object('status','conflict','reason','planning_selection_invalid'); end if;
    -- Expand explicit Story selections in the same transaction, including Done
    -- children, only for this owner. The baseline still checks all activities.
    select array_agg(distinct id) into v_ids from (
      select unnest(coalesce(v_ids,array[]::uuid[])) as id
      union all
      select a.id from public.activities a
        where a.owner_id=v_owner and a.type='subtask' and a.archived_at is null
          and a.parent_id=any(v_ids)
    ) selected;
    v_plan:=coalesce(nullif(v_content->>'target_sprint_id','')::uuid,(p_data->>'new_sprint_id')::uuid);
    if v_plan is null then raise exception 'ID Sprint mancante'; end if;
    select * into v_sprint from public.sprints where id=v_plan for update;
    if found and (v_sprint.owner_id<>v_owner or v_sprint.lifecycle_state<>'draft') then
      return jsonb_build_object('status','conflict','reason','planning_target_changed'); end if;
    if found and exists(select 1 from public.sprint_activities where sprint_id=v_plan and activity_id<>all(coalesce(v_ids,array[]::uuid[]))) then
      return jsonb_build_object('status','conflict','reason','planning_legacy_links_changed'); end if;
    if not found and v_content->>'target_sprint_id' is not null then
      return jsonb_build_object('status','conflict','reason','planning_target_changed'); end if;
    -- Lock in a stable order and validate all selected rows before inserting any.
    perform 1 from public.activities where owner_id=v_owner and id=any(v_ids) order by id for update;
    for v_activity in select * from public.activities where owner_id=v_owner and id=any(v_ids) loop
      if v_activity.archived_at is not null or (v_activity.status='in_progress' or v_activity.status='done' and v_activity.type<>'subtask') or
        (v_activity.type='story' and not public.story_is_ready(v_activity.description,v_activity.estimate_points)) or
        (v_activity.type='task' and v_activity.estimate_minutes is null) or
        (v_activity.type='subtask' and v_activity.parent_id<>all(coalesce(v_ids,array[]::uuid[]))) then
        raise exception 'Planning activity invalid: %',v_activity.id;
      end if;
    end loop;
    if (select count(*) from public.activities where owner_id=v_owner and id=any(v_ids))<>coalesce(cardinality(v_ids),0) then
      raise exception 'Planning activity missing'; end if;
    perform 1 from public.strategic_nodes where owner_id=v_owner and archived_at is null order by id for share;
    perform 1 from public.strategic_links where owner_id=v_owner and removed_at is null order by id for share;
    perform 1 from public.review_candidates where owner_id=v_owner and superseded_at is null order by activity_id,sprint_id for share;
    -- Direct authenticated edits need not take the owner advisory lock. Recheck
    -- after row locks, before any membership or activation write.
    if v_content->'baseline' is distinct from public.planning_baseline() then
      raise exception 'Planning snapshot changed during activation'; end if;
    if v_sprint.id is null then
      insert into public.sprints(id,owner_id,starts_on,ends_on,goal,capacity_minutes,capacity_sp,lifecycle_state)
        values(v_plan,v_owner,(v_content->>'starts_on')::date,(v_content->>'ends_on')::date,
          btrim(v_content->>'goal'),(v_content->>'capacity_minutes')::integer,(v_content->>'capacity_sp')::numeric,'draft');
    else
      update public.sprints set starts_on=(v_content->>'starts_on')::date,ends_on=(v_content->>'ends_on')::date,
        goal=btrim(v_content->>'goal'),capacity_minutes=(v_content->>'capacity_minutes')::integer,
        capacity_sp=(v_content->>'capacity_sp')::numeric where id=v_plan;
    end if;
    insert into public.sprint_activities(sprint_id,activity_id,owner_id)
      select v_plan,a.id,v_owner from public.activities a where a.id=any(v_ids)
      order by case when a.type='subtask' then 1 else 0 end,a.id
      on conflict(sprint_id,activity_id) do nothing;
    select jsonb_build_object('task_minutes',coalesce(sum(a.estimate_minutes) filter(where a.type='task'),0),
      'selected_sp',coalesce(sum(a.estimate_points) filter(where a.type='story'),0)) into v_summary
      from public.activities a where a.id=any(v_ids);
    if ((v_summary->>'task_minutes')::integer>(v_content->>'capacity_minutes')::integer or
      (v_summary->>'selected_sp')::numeric>(v_content->>'capacity_sp')::numeric) and
      v_content->>'confirmed_overrun' is distinct from 'true' then
      raise exception 'Planning overrun unconfirmed'; end if;
    v_forecast:=v_content->'forecast';
    insert into public.sprint_plans(sprint_id,owner_id,snapshot)
      select v_plan,v_owner,jsonb_build_object('goal',btrim(v_content->>'goal'),
        'starts_on',v_content->>'starts_on','ends_on',v_content->>'ends_on',
        'capacity_minutes',(v_content->>'capacity_minutes')::integer,'capacity_sp',(v_content->>'capacity_sp')::numeric,
        'activities',coalesce((select jsonb_agg(to_jsonb(a) order by a.id) from public.sprint_activities sa
          join public.activities a on a.id=sa.activity_id where sa.sprint_id=v_plan),'[]'::jsonb),
        'strategic_links',coalesce((select jsonb_agg(to_jsonb(l) order by l.id) from public.strategic_links l
          where l.removed_at is null and l.owner_id=v_owner and exists(select 1 from public.sprint_activities sa
            join public.activities a on a.id=sa.activity_id where sa.sprint_id=v_plan and
            l.activity_id=case when a.type='subtask' then a.parent_id else a.id end)),'[]'::jsonb),
        'strategic_nodes',coalesce((select jsonb_agg(to_jsonb(n) order by n.id) from public.strategic_nodes n
          where n.owner_id=v_owner and (exists(select 1 from public.strategic_links l
            join public.sprint_activities sa on sa.sprint_id=v_plan join public.activities a on a.id=sa.activity_id
            where l.kr_id=n.id and l.removed_at is null and
              l.activity_id=case when a.type='subtask' then a.parent_id else a.id end)
            or exists(select 1 from public.strategic_nodes kr join public.strategic_links l on l.kr_id=kr.id
              join public.sprint_activities sa on sa.sprint_id=v_plan join public.activities a on a.id=sa.activity_id
              where kr.parent_id=n.id and l.removed_at is null and
                l.activity_id=case when a.type='subtask' then a.parent_id else a.id end))),'[]'::jsonb),
        'forecast',v_forecast,'confirmed_overrun',v_content->'confirmed_overrun');
    perform set_config('app.planning_activating',v_plan::text,true);
    update public.sprints set lifecycle_state='active' where id=v_plan;
    perform set_config('app.planning_activating','',true);
    delete from public.sprint_planning_drafts where owner_id=v_owner;
    v_result:=jsonb_build_object('status','applied','sprint_id',v_plan);
  else
    select * into v_sprint from public.sprints where id=(p_data->>'sprint_id')::uuid and owner_id=v_owner for update;
    if not found or v_sprint.lifecycle_state<>'active' or v_sprint.sync_version is distinct from (p_expected->>'sprint_version')::bigint then
      return jsonb_build_object('status','conflict','reason','replan_sprint_changed'); end if;
    if jsonb_typeof(v_changes)<>'array' or (p_data->>'remaining_minutes')::integer<0 or
      p_data->>'source' is distinct from 'manual' then raise exception 'Adattamento non valido'; end if;
    if (select count(*) from jsonb_array_elements(v_changes))<>
      (select count(distinct value->>'activity_id') from jsonb_array_elements(v_changes)) then
      raise exception 'Adattamenti duplicati'; end if;
    select remaining_minutes into v_previous from public.sprint_replans where sprint_id=v_sprint.id order by created_at desc,id desc limit 1;
    for v_change in select value from jsonb_array_elements(v_changes) loop
      v_id:=(v_change->>'activity_id')::uuid;
      select * into v_activity from public.activities where id=v_id and owner_id=v_owner for update;
      if not found or v_activity.archived_at is not null then raise exception 'Replan activity changed'; end if;
      if v_activity.sync_version is distinct from (select (item->>'version')::bigint from jsonb_array_elements(p_expected->'activities') item
        where item->>'id'=v_id::text) then raise exception 'Replan activity changed'; end if;
      if v_change->>'action'='remove' then
        if not exists(select 1 from public.sprint_activities where sprint_id=v_sprint.id and activity_id=v_id) then
          raise exception 'Replan membership changed'; end if;
        if v_activity.status='in_progress' or exists(select 1 from public.time_sessions where activity_id=v_id and ended_at is null) or
          (v_activity.type='story' and exists(select 1 from public.sprint_activities sa join public.activities child
            on child.id=sa.activity_id where sa.sprint_id=v_sprint.id and child.parent_id=v_id and
            not exists(select 1 from jsonb_array_elements(v_changes) c where c->>'activity_id'=child.id::text and c->>'action'='remove'))) then
          raise exception 'Replan activity in progress'; end if;
        delete from public.sprint_activities where sprint_id=v_sprint.id and activity_id=v_id;
      elsif v_change->>'action'='add' then
        if exists(select 1 from public.sprint_activities where sprint_id=v_sprint.id and activity_id=v_id) then
          if v_activity.type='subtask' and exists(select 1 from jsonb_array_elements(v_changes) c
            where c->>'activity_id'=v_activity.parent_id::text and c->>'action'='add') then continue; end if;
          raise exception 'Replan membership changed'; end if;
        if v_activity.type='story' and not public.story_is_ready(v_activity.description,v_activity.estimate_points) or
          v_activity.type='task' and v_activity.estimate_minutes is null or
          v_activity.type='subtask' and not exists(select 1 from public.sprint_activities where sprint_id=v_sprint.id and activity_id=v_activity.parent_id) then
          raise exception 'Replan activity invalid'; end if;
        insert into public.sprint_activities(sprint_id,activity_id,owner_id) values(v_sprint.id,v_id,v_owner)
          on conflict do nothing;
      else raise exception 'Azione adattamento non valida'; end if;
    end loop;
    -- A capacity-only replan also advances the Sprint version, so a second
    -- device cannot silently replace a residual-capacity decision.
    update public.sprints set updated_at=clock_timestamp() where id=v_sprint.id;
    insert into public.sprint_replans(id,sprint_id,owner_id,operation_id,previous_remaining_minutes,remaining_minutes,changes,source)
      values(p_operation_id,v_sprint.id,v_owner,p_operation_id,v_previous,(p_data->>'remaining_minutes')::integer,v_changes,p_data->>'source');
  end if;
  insert into public.sync_receipts(owner_id,operation_id,request_fingerprint,result)
    values(v_owner,p_operation_id,v_fingerprint,v_result);
  return v_result;
end;
$$;

revoke all on function public.apply_offline_operation_core(uuid,text,jsonb,jsonb), public.apply_planning_operation(uuid,text,jsonb,jsonb) from public,anon,authenticated;
