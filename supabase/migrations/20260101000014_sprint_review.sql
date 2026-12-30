-- Increment 10. Additive review storage and a single protected finalization path.
create table public.sprint_review_drafts (
  sprint_id uuid primary key references public.sprints(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete cascade,
  content jsonb not null,
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default clock_timestamp()
);
create table public.sprint_reviews (
  sprint_id uuid primary key references public.sprints(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete cascade,
  content jsonb not null,
  before_snapshot jsonb not null,
  strategy_snapshot jsonb not null,
  metrics jsonb not null,
  applied_adaptations jsonb not null,
  finalized_at timestamptz not null
);
create table public.review_candidates (
  activity_id uuid not null references public.activities(id) on delete restrict,
  sprint_id uuid not null references public.sprints(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete cascade,
  review_id uuid not null,
  superseded_at timestamptz,
  primary key (activity_id, sprint_id)
);
create index review_candidates_owner on public.review_candidates(owner_id, activity_id);
create unique index review_candidates_one_current on public.review_candidates(activity_id) where superseded_at is null;

alter table public.sprint_review_drafts enable row level security;
alter table public.sprint_reviews enable row level security;
alter table public.review_candidates enable row level security;
create policy review_drafts_read on public.sprint_review_drafts for select to authenticated using
  (owner_id=(select auth.uid()) and (select public.is_authorized()));
create policy reviews_read on public.sprint_reviews for select to authenticated using
  (owner_id=(select auth.uid()) and (select public.is_authorized()));
create policy review_candidates_read on public.review_candidates for select to authenticated using
  (owner_id=(select auth.uid()) and (select public.is_authorized()));
grant select on public.sprint_review_drafts,public.sprint_reviews,public.review_candidates to authenticated;
revoke all on public.sprint_review_drafts,public.sprint_reviews,public.review_candidates from anon;
revoke insert,update,delete,truncate,references,trigger on public.sprint_review_drafts,public.sprint_reviews,public.review_candidates from authenticated;

create function public.expire_review_candidate() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name='sprint_activities' then
    update public.review_candidates c set superseded_at=clock_timestamp()
      where c.activity_id=new.activity_id and c.owner_id=new.owner_id and c.superseded_at is null
        and c.sprint_id<>new.sprint_id and exists(select 1 from public.sprint_reviews r
          where r.sprint_id=c.sprint_id and r.finalized_at<=new.added_at);
  elsif new.status='done' or new.archived_at is not null then
    update public.review_candidates set superseded_at=clock_timestamp()
      where activity_id=new.id and owner_id=new.owner_id and superseded_at is null;
  end if;
  return null;
end;
$$;
create trigger expire_review_candidate_on_planning after insert on public.sprint_activities
  for each row execute function public.expire_review_candidate();
create trigger expire_review_candidate_on_activity after update of status,archived_at on public.activities
  for each row execute function public.expire_review_candidate();
revoke all on function public.expire_review_candidate() from public,anon,authenticated;

create function public.guard_review_finalization() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.closed_at is distinct from old.closed_at and new.closed_at is not null
    and current_setting('app.review_finalizing',true) is distinct from new.id::text then
    raise exception 'Sprint Review obbligatoria prima della chiusura';
  end if;
  return new;
end;
$$;
create trigger guard_review_finalization before update on public.sprints
  for each row execute function public.guard_review_finalization();
revoke all on function public.guard_review_finalization() from public,anon,authenticated;

-- The baseline compares the whole current composition and versions, time and
-- observed strategy. Every concurrent relevant mutation invalidates confirmation.
create function public.review_baseline(p_sprint_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with selected as (
    select s.* from public.sprints s where s.id=p_sprint_id and s.owner_id=(select auth.uid())
  ), entries as (
    select a.* from public.sprint_activities sa join public.activities a on a.id=sa.activity_id
    where sa.sprint_id=p_sprint_id
  ), linked as (
    select distinct l.id,l.kr_id from entries a join public.strategic_links l
      on l.activity_id=case when a.type='subtask' then a.parent_id else a.id end
    join public.strategic_nodes kr on kr.id=l.kr_id and kr.kind='kr' and kr.archived_at is null
    join public.strategic_nodes obj on obj.id=kr.parent_id and obj.kind='objective' and obj.archived_at is null
    where l.removed_at is null and l.owner_id=(select auth.uid())
  ), node_ids as (
    select kr_id as id from linked union
    select kr.parent_id from public.strategic_nodes kr join linked l on l.kr_id=kr.id
  )
  select jsonb_build_object(
    'sprint_version',s.sync_version,
    'activities',coalesce((select jsonb_agg(jsonb_build_object('id',id,'version',sync_version) order by id) from entries),'[]'::jsonb),
    'sessions',coalesce((select jsonb_agg(jsonb_build_object('id',id,
      'started_ms',floor(extract(epoch from started_at)*1000)::bigint,
      'ended_ms',case when ended_at is null then null else floor(extract(epoch from ended_at)*1000)::bigint end) order by id)
      from public.time_sessions where sprint_id=p_sprint_id and owner_id=(select auth.uid())),'[]'::jsonb),
    'strategy',coalesce((select jsonb_agg(jsonb_build_object('id',n.id,'version',n.sync_version) order by n.id)
      from public.strategic_nodes n where n.id in (select id from node_ids)),'[]'::jsonb),
    'links',coalesce((select jsonb_agg(id order by id) from linked),'[]'::jsonb)
  ) from selected s;
$$;
revoke all on function public.review_baseline(uuid) from public,anon,authenticated;

-- A legacy client, direct close_sprint call or replay cannot close after upgrade.
revoke all on function public.close_sprint(uuid,boolean) from public,authenticated,anon;
create or replace function public.close_sprint(p_sprint_id uuid,p_confirm_stop boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Sprint Review obbligatoria prima della chiusura';
end;
$$;
revoke all on function public.close_sprint(uuid,boolean) from public,authenticated,anon;

create function public.apply_review_operation(
  p_operation_id uuid,p_kind text,p_data jsonb,p_expected jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := (select auth.uid());
  v_sprint public.sprints%rowtype;
  v_draft public.sprint_review_drafts%rowtype;
  v_existing public.sync_receipts%rowtype;
  v_fingerprint text := md5(p_kind || p_data::text || p_expected::text);
  v_content jsonb := p_data->'content';
  v_baseline jsonb;
  v_incomplete uuid[];
  v_item record;
  v_action text;
  v_fields jsonb;
  v_adaptations jsonb := '[]'::jsonb;
  v_adaptation jsonb;
  v_result jsonb := '{"status":"applied"}'::jsonb;
  v_before jsonb;
  v_strategy jsonb;
  v_metrics jsonb;
  v_now timestamptz;
  v_activity public.activities%rowtype;
  v_kind text;
  v_data jsonb;
  v_expected jsonb;
  v_apply jsonb;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  if p_operation_id is null or p_kind not in ('review_save','review_abandon','review_finalize') or
    p_data is null or p_data->>'sprint_id' is null then raise exception 'Operazione Review non valida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text,0));
  select * into v_existing from public.sync_receipts where owner_id=v_owner and operation_id=p_operation_id;
  if found then
    if v_existing.request_fingerprint<>v_fingerprint then raise exception 'ID operazione riutilizzato con dati diversi'; end if;
    return v_existing.result;
  end if;
  select * into v_sprint from public.sprints where id=(p_data->>'sprint_id')::uuid and owner_id=v_owner for update;
  if not found or v_sprint.lifecycle_state<>'active' then
    return jsonb_build_object('status','conflict','reason','review_sprint_changed','remote',to_jsonb(v_sprint));
  end if;
  select * into v_draft from public.sprint_review_drafts where sprint_id=v_sprint.id for update;
  if coalesce(v_draft.revision,0)<>coalesce((p_expected->>'revision')::bigint,-1) then
    return jsonb_build_object('status','conflict','reason','review_draft_changed','remote',to_jsonb(v_draft));
  end if;
  if p_kind='review_save' then
    if jsonb_typeof(v_content)<>'object' or jsonb_typeof(v_content->'decisions')<>'object' or
      jsonb_typeof(v_content->'adaptations')<>'array' or jsonb_typeof(v_content->'baseline')<>'object' then
      raise exception 'Bozza Review non valida';
    end if;
    insert into public.sprint_review_drafts(sprint_id,owner_id,content)
      values(v_sprint.id,v_owner,v_content)
      on conflict (sprint_id) do update set content=excluded.content,revision=public.sprint_review_drafts.revision+1,
        updated_at=clock_timestamp();
  elsif p_kind='review_abandon' then
    delete from public.sprint_review_drafts where sprint_id=v_sprint.id;
  else
    if v_draft.sprint_id is null or v_content is distinct from v_draft.content then
      return jsonb_build_object('status','conflict','reason','review_draft_changed','remote',to_jsonb(v_draft));
    end if;
    -- Authenticated clients may edit ordinary activity fields directly. Lock
    -- the Sprint composition before comparing versions and freezing history.
    perform 1 from public.activities a join public.sprint_activities sa on sa.activity_id=a.id
      where sa.sprint_id=v_sprint.id order by a.id for update of a;
    v_baseline := public.review_baseline(v_sprint.id);
    if v_content->'baseline' is distinct from v_baseline or p_expected->'baseline' is distinct from v_baseline then
      return jsonb_build_object('status','conflict','reason','review_snapshot_changed','remote',v_baseline);
    end if;
    if exists(select 1 from public.activities where owner_id=v_owner and status='in_progress' and archived_at is null)
      or exists(select 1 from public.time_sessions where owner_id=v_owner and ended_at is null) then
      return jsonb_build_object('status','conflict','reason','review_wip_active');
    end if;
    if nullif(btrim(coalesce(v_sprint.goal,'')),'') is not null then
      if v_content->>'assessment' is null or v_content->>'assessment' not in ('achieved','partial','not_achieved') or
        nullif(btrim(coalesce(v_content->>'rationale','')),'') is null then
        return jsonb_build_object('status','conflict','reason','review_goal_incomplete');
      end if;
    elsif v_content->>'assessment' is distinct from 'undefined' then
      return jsonb_build_object('status','conflict','reason','review_goal_invalid');
    end if;
    select coalesce(array_agg(a.id order by a.id),array[]::uuid[]) into v_incomplete
      from public.sprint_activities sa join public.activities a on a.id=sa.activity_id
      where sa.sprint_id=v_sprint.id and a.status<>'done';
    if (select count(*) from jsonb_object_keys(coalesce(v_content->'decisions','{}'::jsonb)))<>cardinality(v_incomplete) then
      return jsonb_build_object('status','conflict','reason','review_decisions_incomplete');
    end if;
    for v_item in select a.* from public.sprint_activities sa join public.activities a on a.id=sa.activity_id
      where sa.sprint_id=v_sprint.id and a.status<>'done' loop
      v_action := v_content->'decisions'->v_item.id::text->>'action';
      if v_action is null or v_action not in ('keep','refine','archive') or
        v_content->'decisions'->v_item.id::text->>'confirmed' is distinct from 'true' then
        return jsonb_build_object('status','conflict','reason','review_decisions_incomplete');
      end if;
      if v_action='refine' then
        v_fields := v_content->'decisions'->v_item.id::text->'fields';
        if jsonb_typeof(v_fields)<>'object' or exists(select 1 from jsonb_object_keys(v_fields) k
          where k not in ('title','description','estimate_points','estimate_minutes')) then
          return jsonb_build_object('status','conflict','reason','review_refinement_invalid');
        end if;
        v_adaptations := v_adaptations || jsonb_build_array(jsonb_build_object('kind','update','activity_id',v_item.id,'fields',v_fields));
      elsif v_action='archive' then
        v_adaptations := v_adaptations || jsonb_build_array(jsonb_build_object('kind','archive','activity_id',v_item.id));
      end if;
    end loop;
    if jsonb_typeof(v_content->'adaptations')<>'array' then raise exception 'Adattamenti non validi'; end if;
    for v_adaptation in select value from jsonb_array_elements(v_content->'adaptations') loop
      if v_adaptation->>'confirmed' is distinct from 'true' or v_adaptation->>'kind' is null or
        v_adaptation->>'kind' not in ('create','update','archive') then
        return jsonb_build_object('status','conflict','reason','review_adaptation_unconfirmed');
      end if;
      if v_adaptation->>'kind'='create' and v_adaptation->'fields'->>'type' not in ('story','task','subtask') then
        return jsonb_build_object('status','conflict','reason','review_adaptation_invalid');
      end if;
      v_adaptations := v_adaptations || jsonb_build_array(v_adaptation);
    end loop;
    -- Snapshot and deterministic metrics are materialized before any adaptation.
    v_now := clock_timestamp();
    select jsonb_build_object('sprint',to_jsonb(v_sprint),
      'activities',coalesce((select jsonb_agg(to_jsonb(a) order by a.id) from public.sprint_activities sa
        join public.activities a on a.id=sa.activity_id where sa.sprint_id=v_sprint.id),'[]'::jsonb),
      'links',coalesce((select jsonb_agg(to_jsonb(sa) order by sa.activity_id) from public.sprint_activities sa
        where sa.sprint_id=v_sprint.id),'[]'::jsonb),
      'sessions',coalesce((select jsonb_agg(to_jsonb(ts) order by ts.id) from public.time_sessions ts
        where ts.sprint_id=v_sprint.id),'[]'::jsonb)) into v_before;
    select coalesce(jsonb_agg(jsonb_build_object('kr',to_jsonb(kr),'objective',to_jsonb(obj),
      'activity_ids',(select jsonb_agg(distinct sa.activity_id) from public.sprint_activities sa
        join public.activities a on a.id=sa.activity_id join public.strategic_links l2
          on l2.activity_id=case when a.type='subtask' then a.parent_id else a.id end
        where sa.sprint_id=v_sprint.id and l2.kr_id=kr.id and l2.removed_at is null)) order by kr.id),'[]'::jsonb)
      into v_strategy from public.strategic_nodes kr join public.strategic_nodes obj on obj.id=kr.parent_id
      where kr.id in (select distinct l.kr_id from public.sprint_activities sa
        join public.activities a on a.id=sa.activity_id join public.strategic_links l
          on l.activity_id=case when a.type='subtask' then a.parent_id else a.id end
        where sa.sprint_id=v_sprint.id and l.removed_at is null) and kr.archived_at is null and obj.archived_at is null;
    select jsonb_build_object('capacity_minutes',v_sprint.capacity_minutes,'capacity_sp',v_sprint.capacity_sp,
      'actual_seconds',coalesce((select sum(extract(epoch from ts.ended_at-ts.started_at)) from public.time_sessions ts
        where ts.sprint_id=v_sprint.id),0),
      'independent_task_estimate_minutes',coalesce((select sum(a.estimate_minutes) from public.sprint_activities sa
        join public.activities a on a.id=sa.activity_id where sa.sprint_id=v_sprint.id and a.type='task'),0),
      'planned_sp',coalesce((select sum(a.estimate_points) from public.sprint_activities sa join public.activities a
        on a.id=sa.activity_id where sa.sprint_id=v_sprint.id and a.type='story'),0),
      'completed_sp',coalesce((select sum(a.estimate_points) from public.sprint_activities sa join public.activities a
        on a.id=sa.activity_id where sa.sprint_id=v_sprint.id and a.type='story' and a.status='done'),0),
      'total_count',(select count(*) from public.sprint_activities where sprint_id=v_sprint.id),
      'completed_count',(select count(*) from public.sprint_activities sa join public.activities a on a.id=sa.activity_id
        where sa.sprint_id=v_sprint.id and a.status='done')) into v_metrics;
    update public.sprint_activities sa set closed_snapshot=jsonb_build_object(
      'title',a.title,'description',a.description,'type',a.type,'parent_id',a.parent_id,'priority',a.priority,
      'rank',a.rank,'status',a.status,'estimate_points',a.estimate_points,'estimate_minutes',a.estimate_minutes,
      'archived_at',a.archived_at) from public.activities a where sa.sprint_id=v_sprint.id and sa.activity_id=a.id;
    perform set_config('app.review_finalizing',v_sprint.id::text,true);
    update public.sprints set closed_at=v_now,closed_metrics=v_metrics where id=v_sprint.id;
    perform set_config('app.review_finalizing','',true);
    update public.review_candidates set superseded_at=v_now where superseded_at is null and activity_id in
      (select activity_id from public.sprint_activities where sprint_id=v_sprint.id);
    for v_item in select a.id from public.sprint_activities sa join public.activities a on a.id=sa.activity_id
      where sa.sprint_id=v_sprint.id and a.status<>'done' loop
      v_action := v_content->'decisions'->v_item.id::text->>'action';
      if v_action in ('keep','refine') then
        insert into public.review_candidates(activity_id,sprint_id,owner_id,review_id)
          values(v_item.id,v_sprint.id,v_owner,p_operation_id);
      end if;
    end loop;
    -- Reuse the established activity validator/RPC inside the same transaction.
    for v_adaptation in select value from jsonb_array_elements(v_adaptations)
      where value->>'kind'<>'archive' loop
      v_kind := case when v_adaptation->>'kind'='create' then 'activity_create' else 'activity_update' end;
      v_fields := v_adaptation->'fields';
      if v_kind='activity_update' then
        select * into v_activity from public.activities where id=(v_adaptation->>'activity_id')::uuid and owner_id=v_owner;
        if not found or v_activity.archived_at is not null or exists(select 1 from jsonb_object_keys(v_fields) k
          where k not in ('title','description','estimate_points','estimate_minutes','due_date','priority')) then
          raise exception 'Adattamento attività non valido';
        end if;
        select coalesce(jsonb_object_agg(k,to_jsonb(v_activity)->k),'{}'::jsonb) into v_expected
          from jsonb_object_keys(v_fields) k;
        v_expected := jsonb_build_object('fields',v_expected);
        v_data := jsonb_build_object('id',v_activity.id,'fields',v_fields);
      else
        v_expected := '{}'::jsonb;
        v_data := jsonb_build_object('id',v_adaptation->>'id','fields',v_fields);
      end if;
      v_apply := public.apply_offline_operation_inc6(gen_random_uuid(),v_kind,v_data,v_expected);
      if v_apply->>'status'<>'applied' then raise exception 'Adattamento non applicabile: %',v_apply->>'reason'; end if;
    end loop;
    for v_adaptation in select value from jsonb_array_elements(v_adaptations)
      where value->>'kind'='archive' order by case when exists(select 1 from public.activities a
        where a.id=(value->>'activity_id')::uuid and a.type='subtask') then 0 else 1 end loop
      select * into v_activity from public.activities where id=(v_adaptation->>'activity_id')::uuid and owner_id=v_owner;
      if not found or v_activity.archived_at is not null then
        raise exception 'Archiviazione non valida';
      end if;
      v_apply := public.apply_offline_operation_inc6(gen_random_uuid(),'activity_archive',
        jsonb_build_object('id',v_activity.id,'at',v_now),jsonb_build_object('version',v_activity.sync_version));
      if v_apply->>'status'<>'applied' then raise exception 'Archiviazione non applicabile: %',v_apply->>'reason'; end if;
    end loop;
    insert into public.sprint_reviews(sprint_id,owner_id,content,before_snapshot,strategy_snapshot,metrics,applied_adaptations,finalized_at)
      values(v_sprint.id,v_owner,v_content,v_before,jsonb_build_object('rows',v_strategy),v_metrics,v_adaptations,v_now);
    delete from public.sprint_review_drafts where sprint_id=v_sprint.id;
  end if;
  insert into public.sync_receipts(owner_id,operation_id,request_fingerprint,result)
    values(v_owner,p_operation_id,v_fingerprint,v_result);
  return v_result;
end;
$$;
revoke all on function public.apply_review_operation(uuid,text,jsonb,jsonb) from public,anon,authenticated;

alter function public.apply_offline_operation(uuid,text,jsonb,jsonb) rename to apply_offline_operation_inc10_previous;
revoke all on function public.apply_offline_operation_inc10_previous(uuid,text,jsonb,jsonb) from public,anon,authenticated;
create function public.apply_offline_operation(
  p_operation_id uuid,p_kind text,p_data jsonb,p_expected jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  if p_kind='sprint_close' then return jsonb_build_object('status','conflict','reason','review_required'); end if;
  if p_kind in ('review_save','review_abandon','review_finalize') then
    return public.apply_review_operation(p_operation_id,p_kind,p_data,p_expected);
  end if;
  return public.apply_offline_operation_inc10_previous(p_operation_id,p_kind,p_data,p_expected);
end;
$$;
revoke all on function public.apply_offline_operation(uuid,text,jsonb,jsonb) from public,anon;
grant execute on function public.apply_offline_operation(uuid,text,jsonb,jsonb) to authenticated;
