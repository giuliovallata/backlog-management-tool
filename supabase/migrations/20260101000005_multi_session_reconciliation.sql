-- BUG-003. Additive companion to 00004; preserve existing receipts and pending
-- two-session operations while new clients reconcile any number in one transaction.
create function public.offline_time_segment(p_source jsonb, p_from timestamptz, p_to timestamptz)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('source_id',p_source->>'id','activity_id',p_source->>'activity_id',
    'sprint_id',p_source->>'sprint_id','from',p_from,'to',p_to);
$$;
revoke all on function public.offline_time_segment(jsonb,timestamptz,timestamptz) from public;

create function public.reconcile_offline_sessions(
  p_operation_id uuid, p_data jsonb, p_expected jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := (select auth.uid());
  v_fingerprint text := md5('session_reconcile_many' || p_data::text || p_expected::text);
  v_receipt public.sync_receipts%rowtype;
  v_local jsonb := p_data->'local_session';
  v_local_activity public.activities%rowtype;
  v_local_start timestamptz;
  v_local_end timestamptz;
  v_cursor timestamptz;
  v_now timestamptz;
  v_remote public.time_sessions%rowtype;
  v_remote_json jsonb;
  v_remote_end timestamptz;
  v_overlap_start timestamptz;
  v_overlap_end timestamptz;
  v_choice jsonb;
  v_original jsonb;
  v_actual jsonb;
  v_remote_ids uuid[] := array[]::uuid[];
  v_remote_open_activity uuid;
  v_remote_open_sprint uuid;
  v_current public.activities%rowtype;
  v_open public.time_sessions%rowtype;
  v_keep uuid := (p_data->>'keep_activity_id')::uuid;
  v_allocation text;
  v_cut timestamptz;
  v_segments jsonb := '[]'::jsonb;
  v_segment jsonb;
  v_source uuid;
  v_used uuid[] := array[]::uuid[];
  v_insert_id uuid;
  v_result jsonb;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  if p_operation_id is null or v_local is null or jsonb_typeof(p_data->'choices') <> 'array'
    or jsonb_typeof(p_expected->'remote_sessions') <> 'array' then
    raise exception 'Riconciliazione non valida';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text,0));
  select * into v_receipt from public.sync_receipts
    where owner_id=v_owner and operation_id=p_operation_id;
  if found then
    if v_receipt.request_fingerprint <> v_fingerprint then
      raise exception 'ID operazione riutilizzato con dati diversi';
    end if;
    return v_receipt.result;
  end if;
  select * into v_local_activity from public.activities
    where id=(v_local->>'activity_id')::uuid and owner_id=v_owner and archived_at is null for update;
  if not found or v_local->>'owner_id' <> v_owner::text or
    exists (select 1 from public.time_sessions where id=(v_local->>'id')::uuid) or
    ((v_local->>'sprint_id')::uuid is not null and not exists (
      select 1 from public.sprints s join public.sprint_activities sa on sa.sprint_id=s.id
        where s.id=(v_local->>'sprint_id')::uuid and s.owner_id=v_owner
          and sa.activity_id=v_local_activity.id)) then
    raise exception 'Sessione locale non valida';
  end if;
  v_now := clock_timestamp();
  v_local_start := (v_local->>'started_at')::timestamptz;
  v_local_end := coalesce((v_local->>'ended_at')::timestamptz,v_now);
  if v_local_start is null or v_local_end <= v_local_start or
    v_local_start > v_now or v_local_end > v_now then
    return jsonb_build_object('status','conflict','reason','invalid_time');
  end if;
  select * into v_current from public.activities where owner_id=v_owner and status='in_progress'
    and not legacy_wip for update;
  select * into v_open from public.time_sessions where owner_id=v_owner and ended_at is null for update;
  if v_current.id is distinct from (p_expected->>'current_id')::uuid then
    return jsonb_build_object('status','conflict','reason','wip_changed','remote',to_jsonb(v_current));
  end if;
  select coalesce(jsonb_agg(to_jsonb(ts) order by ts.started_at,ts.id),'[]'::jsonb)
    into v_actual from public.time_sessions ts where ts.owner_id=v_owner
      and (ts.ended_at is null or ts.ended_at > ts.started_at)
      and ts.started_at < v_local_end and coalesce(ts.ended_at,v_now) > v_local_start;
  if v_actual = '[]'::jsonb or
    (select count(*) from jsonb_array_elements(v_actual)) <>
      (select count(*) from jsonb_array_elements(p_expected->'remote_sessions')) or
    (select count(*) from jsonb_array_elements(v_actual)) <>
      (select count(*) from jsonb_array_elements(p_data->'choices')) then
    return jsonb_build_object('status','conflict','reason','session_set_changed',
      'remote_sessions',v_actual,'current_id',v_current.id);
  end if;
  v_cursor := v_local_start;
  for v_remote in select * from public.time_sessions ts where ts.owner_id=v_owner
    and (ts.ended_at is null or ts.ended_at > ts.started_at)
    and ts.started_at < v_local_end and coalesce(ts.ended_at,v_now) > v_local_start
    order by ts.started_at,ts.id for update loop
    v_remote_json := to_jsonb(v_remote);
    v_original := (select value from jsonb_array_elements(p_expected->'remote_sessions')
      where value->>'id'=v_remote.id::text);
    v_choice := (select value from jsonb_array_elements(p_data->'choices')
      where value->>'remote_session_id'=v_remote.id::text);
    if v_original is null or v_choice is null or
      (v_original->>'started_at')::timestamptz is distinct from v_remote.started_at or
      (v_original->>'ended_at')::timestamptz is distinct from v_remote.ended_at or
      (v_original->>'activity_id')::uuid is distinct from v_remote.activity_id or
      (v_original->>'sprint_id')::uuid is distinct from v_remote.sprint_id or
      (select count(*) from jsonb_array_elements(p_data->'choices')
        where value->>'remote_session_id'=v_remote.id::text) <> 1 then
      return jsonb_build_object('status','conflict','reason','session_set_changed',
        'remote_sessions',v_actual,'current_id',v_current.id);
    end if;
    v_remote_ids := array_append(v_remote_ids,v_remote.id);
    v_remote_end := coalesce(v_remote.ended_at,v_now);
    if v_remote_end < v_remote.started_at or v_remote.started_at > v_now or v_remote_end > v_now then
      return jsonb_build_object('status','conflict','reason','invalid_time');
    end if;
    if v_remote.ended_at is null then
      v_remote_open_activity := v_remote.activity_id;
      v_remote_open_sprint := v_remote.sprint_id;
    end if;
    v_overlap_start := greatest(v_remote.started_at,v_local_start);
    v_overlap_end := least(v_remote_end,v_local_end);
    if v_overlap_end <= v_overlap_start or v_cursor > v_overlap_start then
      return jsonb_build_object('status','conflict','reason','remote_overlap_invalid');
    end if;
    v_allocation := v_choice->>'allocation';
    if v_allocation not in ('remote','local','split_remote_first','split_local_first') or v_allocation is null then
      raise exception 'Scelta sovrapposizione non valida';
    end if;
    if v_allocation like 'split_%' then
      v_cut := (v_choice->>'cut_at')::timestamptz;
      if v_cut is null or v_cut <= v_overlap_start or v_cut >= v_overlap_end then
        return jsonb_build_object('status','conflict','reason','invalid_split',
          'remote_sessions',v_actual,'current_id',v_current.id);
      end if;
    else
      v_cut := null;
    end if;
    if v_remote.started_at < v_overlap_start then
      v_segments := v_segments || jsonb_build_array(public.offline_time_segment(
        v_remote_json,v_remote.started_at,v_overlap_start));
    end if;
    if v_cursor < v_overlap_start then
      v_segments := v_segments || jsonb_build_array(public.offline_time_segment(
        v_local,v_cursor,v_overlap_start));
    end if;
    if v_allocation='remote' then
      v_segments := v_segments || jsonb_build_array(public.offline_time_segment(
        v_remote_json,v_overlap_start,v_overlap_end));
    elsif v_allocation='local' then
      v_segments := v_segments || jsonb_build_array(public.offline_time_segment(
        v_local,v_overlap_start,v_overlap_end));
    elsif v_allocation='split_remote_first' then
      v_segments := v_segments || jsonb_build_array(
        public.offline_time_segment(v_remote_json,v_overlap_start,v_cut),
        public.offline_time_segment(v_local,v_cut,v_overlap_end));
    else
      v_segments := v_segments || jsonb_build_array(
        public.offline_time_segment(v_local,v_overlap_start,v_cut),
        public.offline_time_segment(v_remote_json,v_cut,v_overlap_end));
    end if;
    if v_remote_end > v_overlap_end then
      v_segments := v_segments || jsonb_build_array(public.offline_time_segment(
        v_remote_json,v_overlap_end,v_remote_end));
    end if;
    v_cursor := v_overlap_end;
  end loop;
  if v_cursor < v_local_end then
    v_segments := v_segments || jsonb_build_array(public.offline_time_segment(
      v_local,v_cursor,v_local_end));
  end if;
  if v_open.id is not null and not v_open.id=any(v_remote_ids) then
    return jsonb_build_object('status','conflict','reason','wip_changed','remote',to_jsonb(v_current));
  end if;
  if v_local->>'ended_at' is null and v_remote_open_activity is not null then
    if v_keep is distinct from v_local_activity.id and v_keep is distinct from v_remote_open_activity then
      return jsonb_build_object('status','conflict','reason','choose_active_activity');
    end if;
  elsif v_local->>'ended_at' is null then
    if v_keep is distinct from v_local_activity.id then
      return jsonb_build_object('status','conflict','reason','invalid_active_choice');
    end if;
  elsif v_remote_open_activity is not null then
    if v_keep is distinct from v_remote_open_activity then
      return jsonb_build_object('status','conflict','reason','invalid_active_choice');
    end if;
  elsif v_keep is not null then
    return jsonb_build_object('status','conflict','reason','invalid_active_choice');
  end if;
  -- No segment may overlap an unrelated confirmed session. Remote originals
  -- are replaced only after every validation has passed.
  for v_segment in select value from jsonb_array_elements(v_segments) loop
    if exists (select 1 from public.time_sessions ts where ts.owner_id=v_owner
      and not ts.id=any(v_remote_ids) and
      tstzrange(ts.started_at,coalesce(ts.ended_at,'infinity'::timestamptz),'[)') &&
      tstzrange((v_segment->>'from')::timestamptz,(v_segment->>'to')::timestamptz,'[)')) then
      return jsonb_build_object('status','conflict','reason','session_set_changed',
        'remote_sessions',v_actual,'current_id',v_current.id);
    end if;
  end loop;
  delete from public.time_sessions where owner_id=v_owner and id=any(v_remote_ids);
  for v_segment in select value from jsonb_array_elements(v_segments)
    order by (value->>'from')::timestamptz loop
    v_source := (v_segment->>'source_id')::uuid;
    v_insert_id := case when v_source=any(v_used) then gen_random_uuid() else v_source end;
    v_used := array_append(v_used,v_source);
    insert into public.time_sessions(id,owner_id,activity_id,sprint_id,started_at,ended_at)
      values (v_insert_id,v_owner,(v_segment->>'activity_id')::uuid,
        (v_segment->>'sprint_id')::uuid,(v_segment->>'from')::timestamptz,
        (v_segment->>'to')::timestamptz);
  end loop;
  if v_keep is not null then
    insert into public.time_sessions(owner_id,activity_id,sprint_id,started_at)
      values (v_owner,v_keep,case when v_keep=v_local_activity.id then (v_local->>'sprint_id')::uuid
        else v_remote_open_sprint end,v_now);
  end if;
  if v_current.id is not null and v_current.id <> v_keep then
    update public.activities set status='todo' where id=v_current.id;
  end if;
  if v_keep=v_local_activity.id then
    update public.activities set status='in_progress' where id=v_local_activity.id and status <> 'in_progress';
  elsif v_local->>'ended_at' is not null then
    if coalesce(p_data->>'stop_status','todo') not in ('todo','blocked','done') then
      raise exception 'Stato finale non valido';
    end if;
    update public.activities set status=coalesce(p_data->>'stop_status','todo')
      where id=v_local_activity.id and status <> coalesce(p_data->>'stop_status','todo');
  end if;
  update public.sprints s set closed_metrics=jsonb_set(s.closed_metrics,'{actual_seconds}',
    to_jsonb(coalesce((select sum(extract(epoch from ts.ended_at-ts.started_at))
      from public.time_sessions ts where ts.sprint_id=s.id),0)))
    where s.lifecycle_state='closed' and (s.id=(v_local->>'sprint_id')::uuid or
      s.id in (select distinct (value->>'sprint_id')::uuid from jsonb_array_elements(v_actual)));
  insert into public.sync_resolution_audit(owner_id,operation_id,conflict_kind,
    original_local,original_remote,resolution)
    values (v_owner,p_operation_id,'session_overlap_many',
      jsonb_build_object('session',v_local,'operation',coalesce(p_data->'original_operation','{}'::jsonb)),
      v_actual,jsonb_build_object('choices',p_data->'choices','keep_activity_id',v_keep,
        'segments',v_segments,'decided_at',v_now));
  v_result := jsonb_build_object('status','applied','segments',v_segments);
  insert into public.sync_receipts(owner_id,operation_id,request_fingerprint,result)
    values (v_owner,p_operation_id,v_fingerprint,v_result);
  return v_result;
end;
$$;
revoke all on function public.reconcile_offline_sessions(uuid,jsonb,jsonb) from public;
grant execute on function public.reconcile_offline_sessions(uuid,jsonb,jsonb) to authenticated;
