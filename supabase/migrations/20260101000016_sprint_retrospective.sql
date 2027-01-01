-- Increment 12: immutable Retrospective and one current improvement per owner.
-- Existing Reviews are optional; only Reviews inserted after this migration require Retro.
alter table public.sprint_reviews add column retro_required boolean not null default false;
create function public.mark_review_retro_required() returns trigger language plpgsql set search_path = '' as $$
begin new.retro_required := true; return new; end $$;
create trigger mark_review_retro_required before insert on public.sprint_reviews
  for each row execute function public.mark_review_retro_required();
revoke all on function public.mark_review_retro_required() from public,anon,authenticated;

create table public.sprint_retro_drafts (
  sprint_id uuid primary key references public.sprints(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete cascade,
  content jsonb not null,
  revision bigint not null default 1 check(revision>0),
  updated_at timestamptz not null default clock_timestamp()
);
create table public.sprint_retrospectives (
  sprint_id uuid primary key references public.sprints(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete cascade,
  content jsonb not null,
  evidence jsonb not null,
  previous_action jsonb,
  created_action_id uuid,
  finalized_at timestamptz not null default clock_timestamp()
);
create table public.retro_improvements (
  id uuid primary key references public.activities(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete cascade,
  source_sprint_id uuid not null references public.sprints(id) on delete restrict,
  problem text not null check(length(btrim(problem))>0),
  action_title text not null check(length(btrim(action_title))>0),
  expected_result text not null check(length(btrim(expected_result))>0),
  verification_criterion text not null check(length(btrim(verification_criterion))>0),
  cycle_state text not null check(cycle_state in ('current','closed')),
  version bigint not null default 1,
  created_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz
);
create unique index retro_one_current_per_owner on public.retro_improvements(owner_id) where cycle_state='current';
create index retro_improvements_source on public.retro_improvements(owner_id,source_sprint_id);
create index retrospective_owner_history on public.sprint_retrospectives(owner_id,finalized_at);
alter table public.sprint_retro_drafts enable row level security;
alter table public.sprint_retrospectives enable row level security;
alter table public.retro_improvements enable row level security;
create policy retro_draft_read on public.sprint_retro_drafts for select to authenticated using
  (owner_id=(select auth.uid()) and (select public.is_authorized()));
create policy retrospective_read on public.sprint_retrospectives for select to authenticated using
  (owner_id=(select auth.uid()) and (select public.is_authorized()));
create policy retro_improvement_read on public.retro_improvements for select to authenticated using
  (owner_id=(select auth.uid()) and (select public.is_authorized()));
grant select on public.sprint_retro_drafts,public.sprint_retrospectives,public.retro_improvements to authenticated;
revoke all on public.sprint_retro_drafts,public.sprint_retrospectives,public.retro_improvements from anon;
revoke insert,update,delete,truncate,references,trigger on public.sprint_retro_drafts,public.sprint_retrospectives,public.retro_improvements from authenticated;

create function public.retro_baseline(p_sprint_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('review_finalized_at',(select r.finalized_at from public.sprint_reviews r
    where r.sprint_id=p_sprint_id and r.owner_id=(select auth.uid())),
    'previous_action',coalesce((select jsonb_build_object('id',i.id,'version',i.version,
      'task_version',a.sync_version,'task_status',a.status,'task_archived_at',a.archived_at)
      from public.retro_improvements i join public.activities a on a.id=i.id
      where i.owner_id=(select auth.uid()) and i.cycle_state='current'), 'null'::jsonb));
$$;
revoke all on function public.retro_baseline(uuid) from public,anon,authenticated;

create function public.retro_pending() returns uuid language sql stable security definer set search_path = '' as $$
  select r.sprint_id from public.sprint_reviews r
    where r.owner_id=(select auth.uid()) and r.retro_required and not exists
      (select 1 from public.sprint_retrospectives x where x.sprint_id=r.sprint_id)
    order by r.finalized_at desc,r.sprint_id desc limit 1;
$$;
revoke all on function public.retro_pending() from public,anon,authenticated;

create function public.guard_retro_before_activation() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op='UPDATE' and old.lifecycle_state='draft' and new.lifecycle_state='active'
    and public.retro_pending() is not null then
    raise exception 'Completa la Sprint Retrospective prima di attivare il prossimo Sprint';
  end if;
  return new;
end $$;
create trigger guard_retro_before_activation before update on public.sprints
  for each row execute function public.guard_retro_before_activation();
revoke all on function public.guard_retro_before_activation() from public,anon,authenticated;

create function public.apply_retro_operation(p_operation_id uuid,p_kind text,p_data jsonb,p_expected jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := (select auth.uid()); v_sprint public.sprints%rowtype;
  v_review public.sprint_reviews%rowtype; v_draft public.sprint_retro_drafts%rowtype;
  v_previous public.retro_improvements%rowtype; v_task public.activities%rowtype;
  v_content jsonb := p_data->'content'; v_action jsonb; v_answer jsonb;
  v_action_id uuid; v_result jsonb := '{"status":"applied"}'::jsonb;
  v_receipt public.sync_receipts%rowtype;
  v_fingerprint text := md5(p_kind || p_data::text || p_expected::text);
  v_choice text; v_check jsonb;
begin
  if v_owner is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  if p_operation_id is null or p_kind not in ('retro_save','retro_abandon','retro_finalize') or p_data is null
    then raise exception 'Operazione Retro non valida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text,0));
  select * into v_receipt from public.sync_receipts where owner_id=v_owner and operation_id=p_operation_id;
  if found then
    if v_receipt.request_fingerprint<>v_fingerprint then raise exception 'ID operazione riutilizzato'; end if;
    return v_receipt.result;
  end if;
  select * into v_sprint from public.sprints where id=(p_data->>'sprint_id')::uuid and owner_id=v_owner for update;
  select * into v_review from public.sprint_reviews where sprint_id=v_sprint.id and owner_id=v_owner;
  if v_sprint.id is null or v_sprint.lifecycle_state<>'closed' or v_review.sprint_id is null
    then raise exception 'Retro richiede Sprint Closed con Review'; end if;
  select * into v_draft from public.sprint_retro_drafts where sprint_id=v_sprint.id for update;
  if coalesce(v_draft.revision,0)<>coalesce((p_expected->>'revision')::bigint,-1) then
    return jsonb_build_object('status','conflict','reason','retro_draft_changed','remote',to_jsonb(v_draft)); end if;
  if p_kind='retro_save' then
    if jsonb_typeof(v_content)<>'object' or jsonb_typeof(v_content->'baseline')<>'object' then
      raise exception 'Bozza Retro non valida'; end if;
    insert into public.sprint_retro_drafts(sprint_id,owner_id,content) values(v_sprint.id,v_owner,v_content)
      on conflict(sprint_id) do update set content=excluded.content,
        revision=public.sprint_retro_drafts.revision+1,updated_at=clock_timestamp();
  elsif p_kind='retro_abandon' then
    delete from public.sprint_retro_drafts where sprint_id=v_sprint.id;
  else
    if exists(select 1 from public.sprint_retrospectives where sprint_id=v_sprint.id) then
      return jsonb_build_object('status','conflict','reason','retro_already_finalized'); end if;
    if v_draft.sprint_id is null or v_draft.content is distinct from v_content then
      return jsonb_build_object('status','conflict','reason','retro_draft_changed','remote',to_jsonb(v_draft)); end if;
    select * into v_previous from public.retro_improvements where owner_id=v_owner and cycle_state='current' for update;
    if v_previous.id is not null then select * into v_task from public.activities where id=v_previous.id for update; end if;
    if v_content->'baseline' is distinct from public.retro_baseline(v_sprint.id) or
      p_expected->'baseline' is distinct from public.retro_baseline(v_sprint.id) then
      return jsonb_build_object('status','conflict','reason','retro_evidence_changed','remote',public.retro_baseline(v_sprint.id)); end if;
    if jsonb_typeof(v_content->'answers')<>'array' or jsonb_array_length(v_content->'answers')<>3 then
      raise exception 'Tre risposte richieste'; end if;
    for v_answer in select value from jsonb_array_elements(v_content->'answers') loop
      if jsonb_typeof(v_answer)<>'object' or
        not ((v_answer->>'none')='true' or length(btrim(coalesce(v_answer->>'text','')))>0) then
        raise exception 'Risposta Retro mancante'; end if;
    end loop;
    v_action:=nullif(v_content->'new_action','null'::jsonb);
    v_check:=nullif(v_content->'verification','null'::jsonb);
    v_choice:=v_check->>'decision';
    if v_previous.id is not null then
      if coalesce(v_check->>'result','') not in ('effective','partial','ineffective','not_evaluable') or
        length(btrim(coalesce(v_check->>'evidence','')))=0 or
        coalesce(v_choice,'') not in ('keep','close','replace') or
        (v_check->>'result'='effective' and v_choice<>'close') or
        (v_choice='keep' and v_action is not null) or
        (v_choice='replace' and jsonb_typeof(v_action)<>'object') then
        raise exception 'Verifica miglioramento non valida'; end if;
    elsif v_check is not null then raise exception 'Nessuna azione precedente da verificare'; end if;
    if v_action is not null then
      if jsonb_typeof(v_action)<>'object' or
        length(btrim(coalesce(v_action->>'problem','')))=0 or
        length(btrim(coalesce(v_action->>'title','')))=0 or
        length(btrim(coalesce(v_action->>'expected_result','')))=0 or
        length(btrim(coalesce(v_action->>'criterion','')))=0 or
        coalesce(v_action->>'priority','') not in ('highest','high','medium','low','none') or
        (v_action->>'estimate_minutes') is not null and (v_action->>'estimate_minutes')::integer<=0 or
        v_previous.id is not null and v_choice not in ('replace','close') then
        raise exception 'Azione miglioramento non valida'; end if;
      if v_previous.id is not null and v_choice='close' then raise exception 'Chiusura e nuova azione richiedono sostituzione'; end if;
      v_action_id:=(p_data->>'new_task_id')::uuid;
      if v_action_id is null then raise exception 'ID Task mancante'; end if;
    elsif v_previous.id is null or v_choice<>'keep' then
      if length(btrim(coalesce(v_content->>'no_action_reason','')))=0 then
        raise exception 'Motiva la scelta senza nuova azione'; end if;
    end if;
    if v_previous.id is not null and v_choice in ('close','replace') then
      update public.retro_improvements set cycle_state='closed',ended_at=clock_timestamp(),version=version+1 where id=v_previous.id;
    end if;
    if v_action_id is not null then
      insert into public.activities(id,owner_id,title,description,type,priority,rank,status,estimate_minutes)
        values(v_action_id,v_owner,btrim(v_action->>'title'),
          concat('Problema: ',btrim(v_action->>'problem'),E'\nRisultato atteso: ',btrim(v_action->>'expected_result'),
            E'\nCriterio di verifica: ',btrim(v_action->>'criterion')),
          'task',v_action->>'priority',0,'todo',(v_action->>'estimate_minutes')::integer);
      insert into public.retro_improvements(id,owner_id,source_sprint_id,problem,action_title,expected_result,verification_criterion,cycle_state)
        values(v_action_id,v_owner,v_sprint.id,btrim(v_action->>'problem'),btrim(v_action->>'title'),
          btrim(v_action->>'expected_result'),btrim(v_action->>'criterion'),'current');
    end if;
    insert into public.sprint_retrospectives(sprint_id,owner_id,content,evidence,previous_action,created_action_id)
      values(v_sprint.id,v_owner,v_content,jsonb_build_object('review',to_jsonb(v_review),
        'plan',(select to_jsonb(p) from public.sprint_plans p where p.sprint_id=v_sprint.id),
        'replans',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at,r.id) from public.sprint_replans r where r.sprint_id=v_sprint.id),'[]'::jsonb)),
        case when v_previous.id is null then null else jsonb_build_object('action',to_jsonb(v_previous),'task',to_jsonb(v_task)) end,v_action_id);
    delete from public.sprint_retro_drafts where sprint_id=v_sprint.id;
    v_result:=jsonb_build_object('status','applied','sprint_id',v_sprint.id,'task_id',v_action_id);
  end if;
  insert into public.sync_receipts(owner_id,operation_id,request_fingerprint,result)
    values(v_owner,p_operation_id,v_fingerprint,v_result);
  return v_result;
end $$;
revoke all on function public.apply_retro_operation(uuid,text,jsonb,jsonb) from public,anon,authenticated;

alter function public.apply_offline_operation(uuid,text,jsonb,jsonb) rename to apply_offline_operation_inc12_previous;
revoke all on function public.apply_offline_operation_inc12_previous(uuid,text,jsonb,jsonb) from public,anon,authenticated;
create function public.apply_offline_operation(p_operation_id uuid,p_kind text,p_data jsonb,p_expected jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not public.is_authorized() then raise exception 'Accesso negato'; end if;
  if p_kind in ('retro_save','retro_abandon','retro_finalize') then
    return public.apply_retro_operation(p_operation_id,p_kind,p_data,p_expected); end if;
  if p_kind='planning_activate' and public.retro_pending() is not null then
    return jsonb_build_object('status','conflict','reason','retro_required','remote',jsonb_build_object('sprint_id',public.retro_pending())); end if;
  return public.apply_offline_operation_inc12_previous(p_operation_id,p_kind,p_data,p_expected);
end $$;
revoke all on function public.apply_offline_operation(uuid,text,jsonb,jsonb) from public,anon;
grant execute on function public.apply_offline_operation(uuid,text,jsonb,jsonb) to authenticated;
