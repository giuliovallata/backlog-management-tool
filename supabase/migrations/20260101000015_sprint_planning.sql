-- Increment 11. Additive, owner-scoped Planning and immutable initial baseline.
create table public.sprint_planning_drafts (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  content jsonb not null,
  revision bigint not null default 1 check (revision>0),
  updated_at timestamptz not null default clock_timestamp()
);
create table public.sprint_plans (
  sprint_id uuid primary key references public.sprints(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete cascade,
  snapshot jsonb not null,
  activated_at timestamptz not null default clock_timestamp()
);
create table public.sprint_replans (
  id uuid primary key,
  sprint_id uuid not null references public.sprints(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null,
  previous_remaining_minutes integer,
  remaining_minutes integer not null check (remaining_minutes>=0),
  changes jsonb not null,
  source text not null check (source in ('manual','assistant')),
  created_at timestamptz not null default clock_timestamp(),
  unique(owner_id,operation_id)
);
create index sprint_replans_history on public.sprint_replans(owner_id,sprint_id,created_at);
alter table public.sprint_planning_drafts enable row level security;
alter table public.sprint_plans enable row level security;
alter table public.sprint_replans enable row level security;
create policy planning_drafts_read on public.sprint_planning_drafts for select to authenticated using
  (owner_id=(select auth.uid()) and (select public.is_authorized()));
create policy sprint_plans_read on public.sprint_plans for select to authenticated using
  (owner_id=(select auth.uid()) and (select public.is_authorized()));
create policy sprint_replans_read on public.sprint_replans for select to authenticated using
  (owner_id=(select auth.uid()) and (select public.is_authorized()));
grant select on public.sprint_planning_drafts,public.sprint_plans,public.sprint_replans to authenticated;
revoke all on public.sprint_planning_drafts,public.sprint_plans,public.sprint_replans from anon;
revoke insert,update,delete,truncate,references,trigger on public.sprint_planning_drafts,public.sprint_plans,public.sprint_replans from authenticated;

create function public.planning_baseline() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'activities',coalesce((select jsonb_agg(jsonb_build_object('id',id,'version',sync_version) order by id)
      from public.activities where owner_id=(select auth.uid()) and archived_at is null),'[]'::jsonb),
    'sprints',coalesce((select jsonb_agg(jsonb_build_object('id',id,'version',sync_version,'state',lifecycle_state) order by id)
      from public.sprints where owner_id=(select auth.uid()) and lifecycle_state<>'closed'),'[]'::jsonb),
    'strategy',coalesce((select jsonb_agg(jsonb_build_object('id',id,'version',sync_version) order by id)
      from public.strategic_nodes where owner_id=(select auth.uid()) and archived_at is null),'[]'::jsonb),
    'links',coalesce((select jsonb_agg(jsonb_build_object('id',id,'version',sync_version) order by id)
      from public.strategic_links where owner_id=(select auth.uid()) and removed_at is null),'[]'::jsonb),
    'candidates',coalesce((select jsonb_agg(jsonb_build_object('activity_id',activity_id,'sprint_id',sprint_id)
      order by activity_id,sprint_id) from public.review_candidates where owner_id=(select auth.uid()) and superseded_at is null),'[]'::jsonb)
  );
$$;
revoke all on function public.planning_baseline() from public,anon,authenticated;

-- Old direct inserts, draft activation, and active-to-draft replacement cannot
-- bypass Planning or the Review requirement. Existing Active/Closed rows survive.
create function public.guard_new_sprint_planning() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op='INSERT' then
    if new.lifecycle_state='active' then raise exception 'Sprint Planning obbligatorio per nuove attivazioni'; end if;
  else
    if old.lifecycle_state='active' and new.lifecycle_state='draft' then
      raise exception 'Completa la Sprint Review prima di sostituire lo Sprint attivo';
    end if;
    if old.lifecycle_state='draft' and new.lifecycle_state='active' then
      if nullif(btrim(coalesce(new.goal,'')),'') is null or not exists
        (select 1 from public.sprint_plans where sprint_id=new.id and owner_id=new.owner_id)
        or current_setting('app.planning_activating',true) is distinct from new.id::text then
        raise exception 'Sprint Planning obbligatorio per nuove attivazioni';
      end if;
    end if;
    if old.lifecycle_state='active' and exists(select 1 from public.sprint_plans where sprint_id=old.id)
      and nullif(btrim(coalesce(new.goal,'')),'') is null then raise exception 'Sprint Goal obbligatorio'; end if;
  end if;
  return new;
end;
$$;
create trigger guard_new_sprint_planning before insert or update on public.sprints
  for each row execute function public.guard_new_sprint_planning();
revoke all on function public.guard_new_sprint_planning() from public,anon,authenticated;

create function public.apply_planning_operation(p_operation_id uuid,p_kind text,p_data jsonb,p_expected jsonb)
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
      if v_activity.archived_at is not null or v_activity.status in ('done','in_progress') or
        (v_activity.type='story' and not public.story_is_ready(v_activity.description,v_activity.estimate_points)) or
        (v_activity.type<>'story' and v_activity.estimate_minutes is null) or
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
          raise exception 'Replan membership changed'; end if;
        if v_activity.type='story' and not public.story_is_ready(v_activity.description,v_activity.estimate_points) or
          v_activity.type<>'story' and v_activity.estimate_minutes is null or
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
revoke all on function public.apply_planning_operation(uuid,text,jsonb,jsonb) from public,anon,authenticated;

alter function public.apply_offline_operation(uuid,text,jsonb,jsonb) rename to apply_offline_operation_inc11_previous;
revoke all on function public.apply_offline_operation_inc11_previous(uuid,text,jsonb,jsonb) from public,anon,authenticated;
create function public.apply_offline_operation(p_operation_id uuid,p_kind text,p_data jsonb,p_expected jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  if p_kind in ('sprint_create','sprint_choose_active','sprint_activate_draft') then
    return jsonb_build_object('status','conflict','reason','planning_required');
  end if;
  if p_kind in ('planning_save','planning_abandon','planning_activate','planning_replan') then
    return public.apply_planning_operation(p_operation_id,p_kind,p_data,p_expected);
  end if;
  return public.apply_offline_operation_inc11_previous(p_operation_id,p_kind,p_data,p_expected);
end;
$$;
revoke all on function public.apply_offline_operation(uuid,text,jsonb,jsonb) from public,anon;
grant execute on function public.apply_offline_operation(uuid,text,jsonb,jsonb) to authenticated;
