-- Increment 6. Apply after 00009. Existing ranks and sessions are preserved.
alter table public.activities add column subtask_rank bigint;
with ordered as (
  select id, row_number() over (partition by owner_id,parent_id order by created_at,id) * 1024 as new_rank
  from public.activities where type='subtask'
)
update public.activities a set subtask_rank=o.new_rank from ordered o where a.id=o.id;

create function public.assign_subtask_rank() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.type='subtask' and new.subtask_rank is null then
    perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text || coalesce(new.parent_id::text,''), 0));
    select coalesce(max(subtask_rank),0)+1024 into new.subtask_rank from public.activities
      where owner_id=new.owner_id and parent_id=new.parent_id and id<>new.id;
  elsif new.type<>'subtask' then new.subtask_rank:=null;
  end if;
  return new;
end;
$$;
create trigger assign_subtask_rank before insert or update of type,parent_id on public.activities
  for each row execute function public.assign_subtask_rank();

create function public.guard_increment06_rank() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user='authenticated' and
    (new.rank is distinct from old.rank or new.subtask_rank is distinct from old.subtask_rank)
    and new.type is not distinct from old.type and new.parent_id is not distinct from old.parent_id
    and new.priority is not distinct from old.priority then
    raise exception 'Usa il riordino versionato per modificare la posizione';
  end if;
  return new;
end;
$$;
create trigger guard_increment06_rank before update on public.activities
  for each row execute function public.guard_increment06_rank();

-- Only the versioned operation endpoint may reorder rows. The Increment 1 RPC
-- accepts children in a priority list and cannot express the new hierarchy.
revoke execute on function public.reorder_activities(text,uuid[]) from authenticated,anon;
revoke execute on function public.transition_activity(uuid,text,boolean,uuid) from authenticated,anon;
revoke execute on function public.close_sprint(uuid,boolean) from authenticated,anon;

-- Keep the historic implementation for existing receipts and operation kinds.
alter function public.apply_offline_operation(uuid,text,jsonb,jsonb) rename to apply_offline_operation_inc5;
revoke all on function public.apply_offline_operation_inc5(uuid,text,jsonb,jsonb) from public,authenticated,anon;

create function public.apply_offline_operation(
  p_operation_id uuid,p_kind text,p_data jsonb,p_expected jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := (select auth.uid());
  v_sprint public.sprints%rowtype;
  v_activity public.activities%rowtype;
  v_receipt public.sync_receipts%rowtype;
  v_expected jsonb := p_expected;
  v_fingerprint text;
  v_actual jsonb;
  v_ids uuid[];
  v_id uuid;
  v_index integer;
  v_result jsonb;
  v_inserted boolean := false;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  if p_operation_id is null or p_kind is null or p_data is null then raise exception 'Operazione non valida'; end if;
  if p_kind='transition' and p_data->>'include_sprint_id' is not null then
    v_expected:=p_expected || jsonb_build_object('sprint_id',p_data->>'include_sprint_id');
  end if;
  v_fingerprint:=md5(p_kind || p_data::text || v_expected::text);
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text,0));
  select * into v_receipt from public.sync_receipts where owner_id=v_owner and operation_id=p_operation_id;
  if found then
    if v_receipt.request_fingerprint<>v_fingerprint then raise exception 'ID operazione riutilizzato con dati diversi'; end if;
    return v_receipt.result;
  end if;

  if p_kind in ('activity_reorder','subtask_reorder') then
    if p_kind='activity_reorder' then
      if p_data->>'priority' not in ('highest','high','medium','low','none') then raise exception 'Priorità non valida'; end if;
      select coalesce(jsonb_agg(jsonb_build_object('id',id,'version',sync_version) order by rank,id),'[]'::jsonb)
        into v_actual from public.activities where owner_id=v_owner and archived_at is null
          and type<>'subtask' and priority=p_data->>'priority';
    else
      select coalesce(jsonb_agg(jsonb_build_object('id',id,'version',sync_version) order by subtask_rank,created_at,id),'[]'::jsonb)
        into v_actual from public.activities where owner_id=v_owner and archived_at is null
          and type='subtask' and parent_id=(p_data->>'parent_id')::uuid;
    end if;
    if v_actual is distinct from p_expected->'order' then
      return jsonb_build_object('status','conflict','reason','order_changed','remote',v_actual);
    end if;
    select array_agg(value::uuid order by ordinal) into v_ids
      from jsonb_array_elements_text(p_data->'ids') with ordinality as x(value,ordinal);
    if coalesce(array_length(v_ids,1),0)<>jsonb_array_length(v_actual)
      or coalesce((select count(distinct x) from unnest(v_ids) x),0)<>coalesce(array_length(v_ids,1),0)
      or exists (select 1 from unnest(v_ids) x where not exists
        (select 1 from jsonb_array_elements(v_actual) item where (item->>'id')::uuid=x)) then
      raise exception 'Ordine non valido';
    end if;
    v_index:=0;
    foreach v_id in array v_ids loop
      v_index:=v_index+1;
      if p_kind='activity_reorder' then
        update public.activities set rank=v_index*1024 where id=v_id and owner_id=v_owner;
      else
        update public.activities set subtask_rank=v_index*1024 where id=v_id and owner_id=v_owner;
      end if;
    end loop;
    v_result:=jsonb_build_object('status','applied');

  elsif p_kind='in_progress_include' then
    select * into v_sprint from public.sprints where id=(p_data->>'sprint_id')::uuid and owner_id=v_owner for update;
    select * into v_activity from public.activities where id=(p_data->>'activity_id')::uuid and owner_id=v_owner for update;
    if v_sprint.id is null or v_sprint.lifecycle_state<>'active' or v_sprint.sync_version is distinct from (p_expected->>'sprint_version')::bigint
      or v_activity.id is null or v_activity.archived_at is not null or v_activity.status<>'in_progress'
      or v_activity.sync_version is distinct from (p_expected->>'activity_version')::bigint
      or exists (select 1 from public.sprint_activities where sprint_id=v_sprint.id and activity_id=v_activity.id) then
      return jsonb_build_object('status','conflict','reason','in_progress_inclusion_changed');
    end if;
    insert into public.sprint_activities(sprint_id,activity_id,owner_id) values (v_sprint.id,v_activity.id,v_owner);
    v_result:=jsonb_build_object('status','applied');

  elsif p_kind='transition' then
    select * into v_activity from public.activities where id=(p_data->>'activity_id')::uuid and owner_id=v_owner for update;
    select * into v_sprint from public.sprints where owner_id=v_owner and lifecycle_state='active' for update;
    if v_activity.id is null or v_activity.archived_at is not null then
      return jsonb_build_object('status','conflict','reason','activity_unavailable');
    end if;
    if v_activity.status=p_data->>'status' then
      return jsonb_build_object('status','conflict','reason','status_already_current');
    end if;
    if v_sprint.id is null then return jsonb_build_object('status','conflict','reason','active_sprint_required'); end if;
    if p_data->>'status'='in_progress' and exists (
      select 1 from public.activities current_activity where current_activity.owner_id=v_owner
        and current_activity.status='in_progress' and current_activity.id<>v_activity.id
        and not exists (select 1 from public.sprint_activities sa
          where sa.sprint_id=v_sprint.id and sa.activity_id=current_activity.id)
    ) then return jsonb_build_object('status','conflict','reason','current_wip_outside_sprint'); end if;
    if p_expected ? 'active_sprint_id' and v_sprint.id is distinct from (p_expected->>'active_sprint_id')::uuid then
      return jsonb_build_object('status','conflict','reason','active_sprint_changed');
    end if;
    if exists (select 1 from public.sprint_activities where sprint_id=v_sprint.id and activity_id=v_activity.id) then
      if p_data->>'include_sprint_id' is not null then
        return jsonb_build_object('status','conflict','reason','sprint_membership_changed');
      end if;
      if (p_expected->>'sprint_id')::uuid is distinct from v_sprint.id then
        return jsonb_build_object('status','conflict','reason','sprint_membership_changed');
      end if;
      return public.apply_offline_operation_inc5(p_operation_id,p_kind,p_data,v_expected);
    end if;
    if p_data->>'include_sprint_id' is null or (p_data->>'include_sprint_id')::uuid<>v_sprint.id
      or (p_expected->>'sprint_id')::uuid is not null
      or v_sprint.sync_version is distinct from (p_expected->>'active_sprint_version')::bigint then
      return jsonb_build_object('status','conflict','reason','sprint_inclusion_required');
    end if;
    -- A subtransaction rolls the link back if the legacy transition engine
    -- reports stale WIP/session/version. No partial inclusion is committed.
    begin
      insert into public.sprint_activities(sprint_id,activity_id,owner_id) values (v_sprint.id,v_activity.id,v_owner);
      v_inserted:=true;
      v_result:=public.apply_offline_operation_inc5(p_operation_id,p_kind,p_data,v_expected);
      if v_result->>'status'='conflict' then raise exception 'rollback compound transition' using errcode='P0002'; end if;
    exception when sqlstate 'P0002' then
      v_inserted:=false;
    end;
    if not v_inserted then return v_result; end if;
    return v_result;

  elsif p_kind='sprint_close' then
    if exists (select 1 from public.activities a where a.owner_id=v_owner and a.status='in_progress' and a.archived_at is null)
      or exists (select 1 from public.time_sessions where owner_id=v_owner and sprint_id=(p_data->>'id')::uuid and ended_at is null) then
      return jsonb_build_object('status','conflict','reason','active_timer_must_stop');
    end if;
    return public.apply_offline_operation_inc5(p_operation_id,p_kind,p_data,p_expected);

  elsif p_kind='sprint_choose_active' then
    if exists (select 1 from public.activities where owner_id=v_owner and status='in_progress' and archived_at is null) then
      return jsonb_build_object('status','conflict','reason','active_timer_must_stop');
    end if;
    return public.apply_offline_operation_inc5(p_operation_id,p_kind,p_data,p_expected);

  else
    return public.apply_offline_operation_inc5(p_operation_id,p_kind,p_data,p_expected);
  end if;

  if p_data ? 'resolution' then
    insert into public.sync_resolution_audit(owner_id,operation_id,conflict_kind,original_local,original_remote,resolution)
    values (v_owner,p_operation_id,coalesce(p_data->'resolution'->>'kind',p_kind),
      coalesce(p_data->'resolution'->'local','{}'::jsonb),coalesce(p_data->'resolution'->'remote','{}'::jsonb),p_data->'resolution'->'choice');
  end if;
  insert into public.sync_receipts(owner_id,operation_id,request_fingerprint,result)
    values (v_owner,p_operation_id,v_fingerprint,v_result);
  return v_result;
end;
$$;
revoke all on function public.apply_offline_operation(uuid,text,jsonb,jsonb) from public,anon;
grant execute on function public.apply_offline_operation(uuid,text,jsonb,jsonb) to authenticated;

-- Resuming old WIP starts a new timer. Require a confirmed Sprint association first.
alter function public.regularize_legacy_wip(uuid) rename to regularize_legacy_wip_inc5;
revoke all on function public.regularize_legacy_wip_inc5(uuid) from public,authenticated,anon;
create function public.regularize_legacy_wip(p_resume_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  if exists (
    select 1 from public.activities a where a.owner_id=(select auth.uid()) and a.legacy_wip
      and not exists (select 1 from public.sprints s join public.sprint_activities sa on sa.sprint_id=s.id
        where s.owner_id=a.owner_id and s.lifecycle_state='active' and sa.activity_id=a.id)
  ) then raise exception 'Includi prima tutte le attività legacy nello Sprint attivo'; end if;
  perform public.regularize_legacy_wip_inc5(p_resume_id);
end;
$$;
revoke all on function public.regularize_legacy_wip(uuid) from public,anon;
grant execute on function public.regularize_legacy_wip(uuid) to authenticated;
