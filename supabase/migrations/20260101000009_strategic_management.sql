-- Increment 5. Additive personal OKR model; no existing data is rewritten.
create unique index activities_id_owner_for_strategy on public.activities(id, owner_id);

create table public.strategic_nodes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('vision','annual','objective','kr')),
  parent_id uuid,
  title text not null check (length(btrim(title)) between 1 and 200),
  description text not null default '' check (length(description) <= 5000),
  year integer check (year between 2000 and 2200),
  quarter integer check (quarter between 1 and 4),
  horizon text,
  expected_result text,
  metric text,
  unit text,
  baseline numeric,
  target numeric,
  current_value numeric,
  qualitative text,
  direction text check (direction in ('increase','decrease','binary')),
  mode text check (mode in ('manual','conversational','automatic')),
  auto_metric text check (auto_metric in ('hours','done_count')),
  due_date date,
  weight numeric not null default 1 check (weight > 0),
  weighted boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  sync_version bigint not null default 1,
  unique(id, owner_id),
  foreign key (parent_id, owner_id) references public.strategic_nodes(id, owner_id) on delete restrict,
  constraint strategic_shape check (
    (kind='vision' and parent_id is null and year is null and quarter is null
      and metric is null and unit is null and baseline is null and target is null and current_value is null)
    or (kind='annual' and parent_id is not null and year is not null and quarter is null)
    or (kind='objective' and parent_id is not null and year is not null and quarter is not null
      and metric is null and unit is null and baseline is null and target is null and current_value is null)
    or (kind='kr' and parent_id is not null and year is not null and quarter is not null)
  ),
  constraint strategic_kr_metric check (
    kind <> 'kr' or (metric is not null and unit is not null and baseline is not null and target is not null
      and mode is not null and direction is not null and baseline <> target
      and (direction <> 'increase' or target > baseline)
      and (direction <> 'decrease' or target < baseline)
      and (direction <> 'binary' or (baseline=0 and target=1 and (current_value is null or current_value in (0,1))))
      and ((mode='automatic' and auto_metric is not null) or (mode<>'automatic' and auto_metric is null)))
  ),
  constraint strategic_annual_metric check (
    kind <> 'annual' or (metric is null and unit is null and baseline is null and target is null and current_value is null)
      or (metric is not null and unit is not null and baseline is not null and target is not null and baseline <> target)
  )
);
create unique index strategic_one_current_vision on public.strategic_nodes(owner_id) where kind='vision' and archived_at is null;
create index strategic_parent_idx on public.strategic_nodes(owner_id,parent_id);

create function public.guard_strategic_node() returns trigger language plpgsql set search_path = '' as $$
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
  if new.parent_id is not null then
    select * into v_parent from public.strategic_nodes where id=new.parent_id and owner_id=new.owner_id;
    if not found or v_parent.archived_at is not null or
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
create trigger guard_strategic_node before insert or update on public.strategic_nodes
  for each row execute function public.guard_strategic_node();

create table public.strategic_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  kr_id uuid not null,
  activity_id uuid not null,
  linked_at timestamptz not null default clock_timestamp(),
  removed_at timestamptz,
  sync_version bigint not null default 1,
  foreign key (kr_id,owner_id) references public.strategic_nodes(id,owner_id) on delete restrict,
  foreign key (activity_id,owner_id) references public.activities(id,owner_id) on delete restrict,
  check (removed_at is null or removed_at >= linked_at)
);
create unique index strategic_one_live_link on public.strategic_links(kr_id,activity_id) where removed_at is null;
create index strategic_links_owner_idx on public.strategic_links(owner_id,kr_id);

create table public.strategic_updates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  node_id uuid not null,
  value numeric,
  qualitative text,
  origin text not null check (origin in ('manual','assistant','automatic')),
  at timestamptz not null default clock_timestamp(),
  operation_id uuid not null,
  foreign key (node_id,owner_id) references public.strategic_nodes(id,owner_id) on delete restrict,
  unique(owner_id,operation_id)
);
create index strategic_updates_node_idx on public.strategic_updates(owner_id,node_id,at desc);
create table public.strategic_changes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  node_id uuid not null,
  operation_id uuid not null,
  before_data jsonb,
  after_data jsonb not null,
  at timestamptz not null default clock_timestamp(),
  foreign key (node_id,owner_id) references public.strategic_nodes(id,owner_id) on delete restrict,
  unique(owner_id,operation_id)
);
create index strategic_changes_node_idx on public.strategic_changes(owner_id,node_id,at desc);

alter table public.strategic_nodes enable row level security;
alter table public.strategic_links enable row level security;
alter table public.strategic_updates enable row level security;
alter table public.strategic_changes enable row level security;
create policy strategic_nodes_read on public.strategic_nodes for select to authenticated using
  (owner_id=(select auth.uid()) and (select public.is_authorized()));
create policy strategic_links_read on public.strategic_links for select to authenticated using
  (owner_id=(select auth.uid()) and (select public.is_authorized()));
create policy strategic_updates_read on public.strategic_updates for select to authenticated using
  (owner_id=(select auth.uid()) and (select public.is_authorized()));
create policy strategic_changes_read on public.strategic_changes for select to authenticated using
  (owner_id=(select auth.uid()) and (select public.is_authorized()));
grant select on public.strategic_nodes,public.strategic_links,public.strategic_updates,public.strategic_changes to authenticated;
revoke all on public.strategic_nodes,public.strategic_links,public.strategic_updates,public.strategic_changes from anon;
revoke insert,update,delete,truncate,references,trigger on public.strategic_nodes,public.strategic_links,public.strategic_updates,public.strategic_changes from authenticated;

create function public.apply_strategic_operation(p_operation_id uuid,p_kind text,p_data jsonb,p_expected jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := (select auth.uid());
  v_fingerprint text := md5(p_kind || p_data::text || p_expected::text);
  v_receipt public.sync_receipts%rowtype;
  v_node public.strategic_nodes%rowtype;
  v_link public.strategic_links%rowtype;
  v_fields jsonb := coalesce(p_data->'fields','{}'::jsonb);
  v_key text;
  v_conflicts jsonb := '{}'::jsonb;
  v_changed boolean := false;
  v_result jsonb := '{"status":"applied"}'::jsonb;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  if p_operation_id is null or p_data is null or p_expected is null then raise exception 'Operazione non valida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text,0));
  select * into v_receipt from public.sync_receipts where owner_id=v_owner and operation_id=p_operation_id;
  if found then
    if v_receipt.request_fingerprint<>v_fingerprint then raise exception 'ID operazione riutilizzato'; end if;
    return v_receipt.result;
  end if;
  if p_kind='strategy_create' then
    if exists(select 1 from public.strategic_nodes where id=(p_data->>'id')::uuid) then
      return jsonb_build_object('status','conflict','reason','node_exists'); end if;
    insert into public.strategic_nodes(id,owner_id,kind,parent_id,title,description,year,quarter,horizon,expected_result,
      metric,unit,baseline,target,current_value,qualitative,direction,mode,auto_metric,due_date,weight,weighted)
    values ((p_data->>'id')::uuid,v_owner,v_fields->>'kind',(v_fields->>'parent_id')::uuid,v_fields->>'title',coalesce(v_fields->>'description',''),
      (v_fields->>'year')::integer,(v_fields->>'quarter')::integer,v_fields->>'horizon',v_fields->>'expected_result',
      v_fields->>'metric',v_fields->>'unit',(v_fields->>'baseline')::numeric,(v_fields->>'target')::numeric,
      null,v_fields->>'qualitative',v_fields->>'direction',v_fields->>'mode',
      v_fields->>'auto_metric',(v_fields->>'due_date')::date,coalesce((v_fields->>'weight')::numeric,1),coalesce((v_fields->>'weighted')::boolean,false));
  elsif p_kind in ('strategy_update','strategy_archive','strategy_restore','strategy_value') then
    select * into v_node from public.strategic_nodes where id=(p_data->>'id')::uuid and owner_id=v_owner for update;
    if not found then return jsonb_build_object('status','conflict','reason','node_missing'); end if;
    if p_kind<>'strategy_update' and v_node.sync_version <> (p_expected->>'version')::bigint then
      return jsonb_build_object('status','conflict','reason','node_changed','remote',to_jsonb(v_node)); end if;
    if p_kind='strategy_archive' then
      if v_node.archived_at is not null then return jsonb_build_object('status','conflict','reason','already_archived'); end if;
      update public.strategic_nodes set archived_at=clock_timestamp() where id=v_node.id;
    elsif p_kind='strategy_restore' then
      if v_node.archived_at is null then return jsonb_build_object('status','conflict','reason','not_archived'); end if;
      update public.strategic_nodes set archived_at=null where id=v_node.id;
    elsif p_kind='strategy_value' then
      if v_node.archived_at is not null or v_node.kind not in ('kr','annual') or v_node.kind='kr' and
        (v_node.mode='automatic' or v_node.mode='conversational' and p_data->>'origin'<>'assistant') then
        return jsonb_build_object('status','conflict','reason','value_unavailable'); end if;
      if p_data->>'origin' not in ('manual','assistant') then raise exception 'Origine non valida'; end if;
      if v_node.kind='annual' and v_node.metric is null and p_data->>'value' is not null then raise exception 'Indicatore annuale mancante'; end if;
      if v_node.kind='kr' and v_node.direction='binary' and (p_data->>'value')::numeric not in (0,1) then raise exception 'Valore binario non valido'; end if;
      if v_node.current_value is distinct from (p_data->>'value')::numeric or
        v_node.qualitative is distinct from p_data->>'qualitative' then
        update public.strategic_nodes set current_value=(p_data->>'value')::numeric,qualitative=p_data->>'qualitative' where id=v_node.id;
        insert into public.strategic_updates(owner_id,node_id,value,qualitative,origin,operation_id)
          values(v_owner,v_node.id,(p_data->>'value')::numeric,p_data->>'qualitative',p_data->>'origin',p_operation_id);
      end if;
    else
      if v_node.archived_at is not null then return jsonb_build_object('status','conflict','reason','node_archived'); end if;
      for v_key in select jsonb_object_keys(v_fields) loop
        if v_key not in ('title','description','parent_id','year','quarter','horizon','expected_result','metric','unit','baseline','target',
          'direction','mode','auto_metric','due_date','weight','weighted') then raise exception 'Campo strategico non valido: %',v_key; end if;
        if not (p_expected->'fields' ? v_key) then raise exception 'Valore di partenza mancante'; end if;
        if (to_jsonb(v_node)->v_key) is distinct from (v_fields->v_key) then v_changed := true; end if;
        if (to_jsonb(v_node)->v_key) is distinct from (p_expected->'fields'->v_key) and
          (to_jsonb(v_node)->v_key) is distinct from (v_fields->v_key) then
          v_conflicts := v_conflicts || jsonb_build_object(v_key,jsonb_build_object('base',p_expected->'fields'->v_key,
            'local',v_fields->v_key,'remote',to_jsonb(v_node)->v_key));
        end if;
      end loop;
      if v_conflicts<>'{}'::jsonb then return jsonb_build_object('status','conflict','reason','field_conflict','fields',v_conflicts,'remote',to_jsonb(v_node)); end if;
      if v_changed then update public.strategic_nodes set
        title=case when v_fields ? 'title' then v_fields->>'title' else title end,
        description=case when v_fields ? 'description' then v_fields->>'description' else description end,
        parent_id=case when v_fields ? 'parent_id' then (v_fields->>'parent_id')::uuid else parent_id end,
        year=case when v_fields ? 'year' then (v_fields->>'year')::integer else year end,
        quarter=case when v_fields ? 'quarter' then (v_fields->>'quarter')::integer else quarter end,
        horizon=case when v_fields ? 'horizon' then v_fields->>'horizon' else horizon end,
        expected_result=case when v_fields ? 'expected_result' then v_fields->>'expected_result' else expected_result end,
        metric=case when v_fields ? 'metric' then v_fields->>'metric' else metric end,
        unit=case when v_fields ? 'unit' then v_fields->>'unit' else unit end,
        baseline=case when v_fields ? 'baseline' then (v_fields->>'baseline')::numeric else baseline end,
        target=case when v_fields ? 'target' then (v_fields->>'target')::numeric else target end,
        direction=case when v_fields ? 'direction' then v_fields->>'direction' else direction end,
        mode=case when v_fields ? 'mode' then v_fields->>'mode' else mode end,
        auto_metric=case when v_fields ? 'auto_metric' then v_fields->>'auto_metric' else auto_metric end,
        due_date=case when v_fields ? 'due_date' then (v_fields->>'due_date')::date else due_date end,
        weight=case when v_fields ? 'weight' then (v_fields->>'weight')::numeric else weight end,
        weighted=case when v_fields ? 'weighted' then (v_fields->>'weighted')::boolean else weighted end
      where id=v_node.id; end if;
    end if;
  elsif p_kind='strategy_link_add' then
    select * into v_node from public.strategic_nodes where id=(p_data->>'kr_id')::uuid and owner_id=v_owner;
    if not found or v_node.kind<>'kr' or v_node.archived_at is not null then
      return jsonb_build_object('status','conflict','reason','kr_unavailable'); end if;
    if not exists(select 1 from public.activities where id=(p_data->>'activity_id')::uuid and owner_id=v_owner
      and type in ('story','task') and archived_at is null) then
      return jsonb_build_object('status','conflict','reason','activity_unavailable'); end if;
    if exists(select 1 from public.strategic_links where kr_id=v_node.id and activity_id=(p_data->>'activity_id')::uuid and removed_at is null) then
      return jsonb_build_object('status','conflict','reason','link_exists'); end if;
    if (p_data->>'linked_at')::timestamptz > clock_timestamp()+interval '5 minutes' then raise exception 'Orario di collegamento non valido'; end if;
    insert into public.strategic_links(id,owner_id,kr_id,activity_id,linked_at)
      values((p_data->>'id')::uuid,v_owner,v_node.id,(p_data->>'activity_id')::uuid,
        coalesce((p_data->>'linked_at')::timestamptz,clock_timestamp()));
  elsif p_kind='strategy_link_remove' then
    select * into v_link from public.strategic_links where id=(p_data->>'id')::uuid and owner_id=v_owner for update;
    if not found or v_link.removed_at is not null or v_link.sync_version<>(p_expected->>'version')::bigint then
      return jsonb_build_object('status','conflict','reason','link_changed','remote',to_jsonb(v_link)); end if;
    if exists (select 1 from public.strategic_nodes where id=v_link.kr_id and archived_at is not null) or
      exists (select 1 from public.activities where id=v_link.activity_id and archived_at is not null) then
      return jsonb_build_object('status','conflict','reason','historical_link_readonly'); end if;
    if (p_data->>'removed_at')::timestamptz < v_link.linked_at or
      (p_data->>'removed_at')::timestamptz > clock_timestamp()+interval '5 minutes' then raise exception 'Orario di rimozione non valido'; end if;
    update public.strategic_links set removed_at=coalesce((p_data->>'removed_at')::timestamptz,clock_timestamp()),
      sync_version=sync_version+1 where id=v_link.id;
  else raise exception 'Operazione strategica non consentita';
  end if;
  if p_kind in ('strategy_create','strategy_archive','strategy_restore') or p_kind='strategy_update' and v_changed then
    insert into public.strategic_changes(owner_id,node_id,operation_id,before_data,after_data)
      select v_owner,id,p_operation_id,case when p_kind='strategy_create' then null else to_jsonb(v_node) end,to_jsonb(n)
      from public.strategic_nodes n where n.id=(p_data->>'id')::uuid;
  end if;
  if p_data ? 'resolution' then
    insert into public.sync_resolution_audit(owner_id,operation_id,conflict_kind,original_local,original_remote,resolution)
      values(v_owner,p_operation_id,coalesce(p_data->'resolution'->>'kind','strategy'),p_data->'resolution'->'local',
        p_data->'resolution'->'remote',p_data->'resolution'->'choice');
  end if;
  insert into public.sync_receipts(owner_id,operation_id,request_fingerprint,result)
    values(v_owner,p_operation_id,v_fingerprint,v_result);
  return v_result;
end;
$$;
revoke all on function public.apply_strategic_operation(uuid,text,jsonb,jsonb) from public;
grant execute on function public.apply_strategic_operation(uuid,text,jsonb,jsonb) to authenticated;

-- Capture the actual Done transition. Existing Done rows have no reliable transition time.
alter table public.activities add column status_changed_at timestamptz;
create function public.capture_activity_status_change() returns trigger language plpgsql set search_path = '' as $$
declare v_at timestamptz;
begin
  if current_user='authenticated' and new.status_changed_at is distinct from old.status_changed_at then
    raise exception 'Orario stato riservato alle transizioni protette';
  end if;
  if (new.type is distinct from old.type or new.parent_id is distinct from old.parent_id) and exists
    (select 1 from public.strategic_links where owner_id=new.owner_id and
      activity_id in (old.id,old.parent_id,new.parent_id)) then
    raise exception 'Tipo e parentela bloccati dai collegamenti strategici';
  end if;
  if new.status is distinct from old.status then
    v_at := nullif(current_setting('app.strategy_status_at',true),'')::timestamptz;
    new.status_changed_at := coalesce(v_at,clock_timestamp());
  end if;
  return new;
end;
$$;
create trigger capture_activity_status_change before update on public.activities
  for each row execute function public.capture_activity_status_change();

-- Deferred recalculation sees the final committed shape of session reconciliation,
-- including segment replacement. Repeated trigger calls do not add duplicate history.
create function public.recompute_strategic_metrics(p_owner uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_kr public.strategic_nodes%rowtype; v_value numeric; v_start timestamptz; v_end timestamptz;
begin
  for v_kr in select * from public.strategic_nodes
    where owner_id=p_owner and kind='kr' and mode='automatic' and archived_at is null for update loop
    v_start := make_timestamptz(v_kr.year,(v_kr.quarter-1)*3+1,1,0,0,0,'UTC');
    v_end := v_start + interval '3 months';
    if v_kr.auto_metric='hours' then
      select coalesce(round(sum(extract(epoch from least(ts.ended_at,v_end,coalesce(l.removed_at,'infinity'::timestamptz)) -
        greatest(ts.started_at,v_start,l.linked_at)))::numeric/3600,2),0)
        into v_value
      from public.strategic_links l
      join public.activities a on a.owner_id=l.owner_id and (a.id=l.activity_id or a.parent_id=l.activity_id and a.type='subtask')
      join public.time_sessions ts on ts.owner_id=l.owner_id and ts.activity_id=a.id and ts.ended_at is not null
      where l.kr_id=v_kr.id and l.owner_id=p_owner
        and least(ts.ended_at,v_end,coalesce(l.removed_at,'infinity'::timestamptz)) > greatest(ts.started_at,v_start,l.linked_at);
    else
      select count(distinct a.id)::numeric into v_value
      from public.strategic_links l
      join public.activities a on a.owner_id=l.owner_id and (a.id=l.activity_id or a.parent_id=l.activity_id and a.type='subtask')
      where l.kr_id=v_kr.id and l.owner_id=p_owner and l.removed_at is null
        and a.status='done' and a.status_changed_at>=greatest(l.linked_at,v_start)
        and a.status_changed_at<v_end;
    end if;
    if v_kr.current_value is distinct from v_value then
      update public.strategic_nodes set current_value=v_value where id=v_kr.id;
      insert into public.strategic_updates(owner_id,node_id,value,origin,operation_id)
        values(p_owner,v_kr.id,v_value,'automatic',gen_random_uuid());
    end if;
  end loop;
end;
$$;
revoke all on function public.recompute_strategic_metrics(uuid) from public;
create function public.queue_strategic_recalculation() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name='strategic_nodes' then
    if new.kind='kr' and new.mode='automatic' and new.archived_at is null and
      (tg_op='INSERT' or new.mode is distinct from old.mode or new.auto_metric is distinct from old.auto_metric or
       new.year is distinct from old.year or new.quarter is distinct from old.quarter) then
      perform public.recompute_strategic_metrics(new.owner_id);
    end if;
  elsif tg_table_name='strategic_links' then
    perform public.recompute_strategic_metrics(coalesce(new.owner_id,old.owner_id));
  elsif tg_table_name='activities' then
    if new.status is distinct from old.status or new.parent_id is distinct from old.parent_id or
      new.type is distinct from old.type then perform public.recompute_strategic_metrics(new.owner_id); end if;
  else
    perform public.recompute_strategic_metrics(coalesce(new.owner_id,old.owner_id));
  end if;
  return null;
end;
$$;
revoke all on function public.queue_strategic_recalculation() from public;
create constraint trigger strategic_metric_node after insert or update on public.strategic_nodes
  deferrable initially deferred for each row execute function public.queue_strategic_recalculation();
create constraint trigger strategic_metric_link after insert or update on public.strategic_links
  deferrable initially deferred for each row execute function public.queue_strategic_recalculation();
create constraint trigger strategic_metric_activity after update on public.activities
  deferrable initially deferred for each row execute function public.queue_strategic_recalculation();
create constraint trigger strategic_metric_session after insert or update or delete on public.time_sessions
  deferrable initially deferred for each row execute function public.queue_strategic_recalculation();

-- Preserve offline transition event time without changing an applied migration.
-- The old implementation becomes private; the public RPC name scopes the
-- timestamp to one transaction and clears it afterward.
alter function public.apply_offline_operation(uuid,text,jsonb,jsonb) rename to apply_offline_operation_core;
revoke all on function public.apply_offline_operation_core(uuid,text,jsonb,jsonb) from public,authenticated,anon;
create function public.apply_offline_operation(
  p_operation_id uuid,p_kind text,p_data jsonb,p_expected jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if p_kind='transition' and p_data ? 'at' then
    perform set_config('app.strategy_status_at',p_data->>'at',true);
  end if;
  v_result := public.apply_offline_operation_core(p_operation_id,p_kind,p_data,p_expected);
  perform set_config('app.strategy_status_at','',true);
  return v_result;
end;
$$;
revoke all on function public.apply_offline_operation(uuid,text,jsonb,jsonb) from public;
grant execute on function public.apply_offline_operation(uuid,text,jsonb,jsonb) to authenticated;
