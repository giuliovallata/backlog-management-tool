-- BUG-010: replace only the Ready predicate. The 00012 trigger and existing
-- Sprint associations remain untouched. Whitespace mirrors ECMAScript \s.
create or replace function public.story_is_ready(p_description text, p_points numeric)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  v_match text[];
  v_summary text;
  v_line text;
  v_normalized text;
  v_has_summary boolean := false;
  v_whitespace constant text := E'\t\n\v\f\r ' || chr(160) || chr(5760) ||
    chr(8192) || chr(8193) || chr(8194) || chr(8195) || chr(8196) ||
    chr(8197) || chr(8198) || chr(8199) || chr(8200) || chr(8201) ||
    chr(8202) || chr(8232) || chr(8233) || chr(8239) || chr(8287) ||
    chr(12288) || chr(65279);
begin
  if p_points is null or p_points < 0.01 or p_points > 99999.99 then return false; end if;
  v_match := regexp_match(coalesce(p_description,''), E'(^|\\n)[ \\t]*(Acceptance Criteria|Criteri di accettazione)[ \\t]*:(.*)', 'is');
  if v_match is null then return false; end if;
  v_summary := regexp_replace(p_description, E'(^|\\n)[ \\t]*(Acceptance Criteria|Criteri di accettazione)[ \\t]*:.*$', '', 'is');
  foreach v_line in array regexp_split_to_array(v_summary, E'\\r?\\n') loop
    v_normalized := translate(v_line, v_whitespace, repeat(' ', char_length(v_whitespace)));
    if btrim(regexp_replace(v_normalized, '^([ ]*([-*•]|[0-9]+[.)]))*[ ]*', ''), ' ') <> '' then
      v_has_summary := true;
      exit;
    end if;
  end loop;
  if not v_has_summary then return false; end if;
  foreach v_line in array regexp_split_to_array(v_match[3], E'\\r?\\n') loop
    v_normalized := translate(v_line, v_whitespace, repeat(' ', char_length(v_whitespace)));
    if btrim(regexp_replace(v_normalized, '^([ ]*([-*•]|[0-9]+[.)]))*[ ]*', ''), ' ') <> '' then
      return true;
    end if;
  end loop;
  return false;
end;
$$;
revoke all on function public.story_is_ready(text,numeric) from public,anon,authenticated;
