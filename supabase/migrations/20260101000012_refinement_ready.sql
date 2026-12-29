-- Increment 9: enforce Definition of Ready for every new Story/Sprint link.
-- Existing links are deliberately untouched, including historical and not-Ready Stories.
create function public.story_is_ready(p_description text, p_points numeric)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  v_match text[];
  v_summary text;
  v_line text;
  v_has_criterion boolean := false;
begin
  if p_points is null or p_points < 0.01 or p_points > 99999.99 then return false; end if;
  v_match := regexp_match(coalesce(p_description,''), E'(^|\\n)[ \\t]*(Acceptance Criteria|Criteri di accettazione)[ \\t]*:(.*)', 'is');
  if v_match is null then return false; end if;
  v_summary := btrim(regexp_replace(p_description, E'(^|\\n)[ \\t]*(Acceptance Criteria|Criteri di accettazione)[ \\t]*:.*$', '', 'is'));
  if v_summary = '' then return false; end if;
  foreach v_line in array regexp_split_to_array(v_match[3], E'\\r?\\n') loop
    if btrim(regexp_replace(v_line, E'^[ \\t]*([-*•]|[0-9]+[.)])[ \\t]*', '')) <> '' then
      v_has_criterion := true;
      exit;
    end if;
  end loop;
  return v_has_criterion;
end;
$$;
revoke all on function public.story_is_ready(text,numeric) from public,anon,authenticated;

create function public.guard_story_ready_sprint_link()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_activity public.activities%rowtype;
begin
  if tg_op='UPDATE' and old.sprint_id is not distinct from new.sprint_id
    and old.activity_id is not distinct from new.activity_id
    and old.owner_id is not distinct from new.owner_id then return new; end if;
  -- The row lock serializes refinement edits with planning and replay. A later
  -- edit may make an already linked Story not Ready without removing history.
  select * into v_activity from public.activities where id=new.activity_id for share;
  if not found or v_activity.owner_id is distinct from new.owner_id then
    raise exception 'Attività non disponibile per lo Sprint' using errcode='23514';
  end if;
  if v_activity.type='story' and not public.story_is_ready(v_activity.description,v_activity.estimate_points) then
    raise exception 'Story da rifinire: descrizione, Acceptance Criteria e stima Story Point sono necessari prima di aggiungerla allo Sprint'
      using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_story_ready_sprint_link() from public,anon,authenticated;
create trigger guard_story_ready_sprint_link before insert or update of sprint_id,activity_id,owner_id on public.sprint_activities
for each row execute function public.guard_story_ready_sprint_link();
