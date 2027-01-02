#!/usr/bin/env bash
set -euo pipefail

container="backlog-increment02-test-$$"
output_a="$(mktemp)"
output_b="$(mktemp)"
backup_file=""
cleanup_test_database() {
  docker stop "$container" >/dev/null 2>&1 || true
  unlink "$output_a" 2>/dev/null || true
  unlink "$output_b" 2>/dev/null || true
  if [ -n "$backup_file" ]; then unlink "$backup_file" 2>/dev/null || true; fi
}
trap cleanup_test_database EXIT
docker run --rm --name "$container" -e POSTGRES_PASSWORD=localtest -d postgres:16 >/dev/null
for attempt in $(seq 1 100); do
  if docker logs "$container" 2>&1 | grep -q 'PostgreSQL init process complete' &&
     docker exec "$container" pg_isready -U postgres >/dev/null 2>&1; then break; fi
  if [ "$attempt" -eq 100 ]; then echo 'PostgreSQL non pronto' >&2; exit 1; fi
  sleep 0.2
done
docker exec "$container" psql -U postgres -v ON_ERROR_STOP=1 -c 'create role authenticated; create role anon; create role service_role bypassrls' >/dev/null
docker exec "$container" createdb -U postgres increment02test
docker exec "$container" createdb -U postgres increment02legacy

apply_sql_file() {
  local database="$1"
  local file="$2"
  docker exec -i "$container" psql -U postgres -d "$database" -v ON_ERROR_STOP=1 -f - < "$file" >/dev/null
}

for file in supabase/tests/bootstrap_local.sql supabase/migrations/20260101000000_increment_01.sql \
  supabase/migrations/20260101000001_activity_grants.sql; do
  apply_sql_file increment02test "$file"
done
apply_sql_file increment02test supabase/tests/activity_permissions.sql
apply_sql_file increment02test supabase/migrations/20260101000002_sprints.sql
apply_sql_file increment02test supabase/migrations/20260101000003_sprint_work.sql
apply_sql_file increment02test supabase/tests/increment_02.sql
apply_sql_file increment02test supabase/tests/security_increment_02.sql
apply_sql_file increment02test supabase/migrations/20260101000004_offline_sync.sql
apply_sql_file increment02test supabase/migrations/20260101000005_multi_session_reconciliation.sql
apply_sql_file increment02test supabase/migrations/20260101000006_ai_budget.sql
apply_sql_file increment02test supabase/migrations/20260101000007_ai_budget_hardening.sql
apply_sql_file increment02test supabase/migrations/20260101000008_ai_usage_verification.sql
apply_sql_file increment02test supabase/migrations/20260101000008_ai_usage_verification.sql
apply_sql_file increment02test supabase/migrations/20260101000009_strategic_management.sql
apply_sql_file increment02test supabase/tests/increment_03.sql
apply_sql_file increment02test supabase/tests/bug_003.sql
apply_sql_file increment02test supabase/tests/increment_04_budget.sql
apply_sql_file increment02test supabase/tests/tech_007.sql
apply_sql_file increment02test supabase/tests/increment_05.sql

for file in supabase/tests/bootstrap_local.sql supabase/migrations/20260101000000_increment_01.sql \
  supabase/migrations/20260101000001_activity_grants.sql supabase/migrations/20260101000002_sprints.sql \
  supabase/tests/legacy_before.sql supabase/migrations/20260101000003_sprint_work.sql \
  supabase/tests/legacy_after.sql; do
  apply_sql_file increment02legacy "$file"
done
apply_sql_file increment02legacy supabase/tests/increment_03_upgrade_before.sql
apply_sql_file increment02legacy supabase/migrations/20260101000004_offline_sync.sql
apply_sql_file increment02legacy supabase/migrations/20260101000005_multi_session_reconciliation.sql
apply_sql_file increment02legacy supabase/migrations/20260101000006_ai_budget.sql
apply_sql_file increment02legacy supabase/tests/increment_04_upgrade_before.sql
apply_sql_file increment02legacy supabase/migrations/20260101000007_ai_budget_hardening.sql
apply_sql_file increment02legacy supabase/migrations/20260101000008_ai_usage_verification.sql
apply_sql_file increment02legacy supabase/migrations/20260101000009_strategic_management.sql
apply_sql_file increment02legacy supabase/tests/increment_04_upgrade_after.sql
apply_sql_file increment02legacy supabase/tests/increment_03_upgrade_after.sql

apply_sql_file increment02test supabase/tests/concurrency_fixture.sql
run_transition() {
  local activity_id="$1"
  docker exec "$container" psql -U postgres -d increment02test -v ON_ERROR_STOP=1 -At -c \
    "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000031',false); select public.transition_activity('$activity_id','in_progress');"
}
run_transition '30000000-0000-0000-0000-000000000031' > "$output_a" &
first_pid=$!
run_transition '30000000-0000-0000-0000-000000000032' > "$output_b" &
second_pid=$!
wait "$first_pid"
wait "$second_pid"
counts="$(docker exec "$container" psql -U postgres -d increment02test -At -c \
  "select (select count(*) from public.activities where owner_id='00000000-0000-0000-0000-000000000031' and status='in_progress'),(select count(*) from public.time_sessions where owner_id='00000000-0000-0000-0000-000000000031' and ended_at is null);")"
if [ "$counts" != '1|1' ]; then echo "WIP/sessioni concorrenti non validi: $counts" >&2; exit 1; fi
if ! (grep -q 'changed' "$output_a" && grep -q 'requires_confirmation' "$output_b") &&
   ! (grep -q 'changed' "$output_b" && grep -q 'requires_confirmation' "$output_a"); then
  echo 'La seconda transizione non ha richiesto conferma' >&2
  exit 1
fi
apply_sql_file increment02test supabase/tests/increment_03_concurrency_fixture.sql
run_offline_transition() {
  local activity_id="$1"
  local operation_id="$2"
  local session_id="$3"
  docker exec "$container" psql -U postgres -d increment02test -v ON_ERROR_STOP=1 -At -c \
    "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000071',false); select public.apply_offline_operation('$operation_id','transition',jsonb_build_object('activity_id','$activity_id','status','in_progress','at',clock_timestamp(),'new_session_id','$session_id'),jsonb_build_object('target_version',1,'current_id',null,'current_session_id',null,'sprint_id',null));"
}
run_offline_transition '30000000-0000-0000-0000-000000000071' '40000000-0000-0000-0000-000000000071' '50000000-0000-0000-0000-000000000071' > "$output_a" &
first_pid=$!
run_offline_transition '30000000-0000-0000-0000-000000000072' '40000000-0000-0000-0000-000000000072' '50000000-0000-0000-0000-000000000072' > "$output_b" &
second_pid=$!
wait "$first_pid"
wait "$second_pid"
counts="$(docker exec "$container" psql -U postgres -d increment02test -At -c \
  "select (select count(*) from public.activities where owner_id='00000000-0000-0000-0000-000000000071' and status='in_progress'),(select count(*) from public.time_sessions where owner_id='00000000-0000-0000-0000-000000000071' and ended_at is null),(select count(*) from public.sync_receipts where owner_id='00000000-0000-0000-0000-000000000071');")"
if [ "$counts" != '1|1|1' ]; then echo "Offline WIP/sessioni concorrenti non validi: $counts" >&2; exit 1; fi
if ! (grep -q 'applied' "$output_a" && grep -q 'wip_changed' "$output_b") &&
   ! (grep -q 'applied' "$output_b" && grep -q 'wip_changed' "$output_a"); then
  echo 'La seconda transizione offline non ha segnalato il conflitto' >&2
  exit 1
fi
apply_sql_file increment02test supabase/tests/increment_04_concurrency_fixture.sql
run_ai_reservation() {
  local request_id="$1"
  docker exec "$container" psql -U postgres -d increment02test -v ON_ERROR_STOP=1 -At -c \
    "set role service_role; select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.reserve_ai_usage('$request_id','00000000-0000-0000-0000-000000000094','preview','text','mock',600000);"
}
run_ai_reservation '40000000-0000-0000-0000-000000000094' > "$output_a" &
first_pid=$!
run_ai_reservation '40000000-0000-0000-0000-000000000095' > "$output_b" &
second_pid=$!
wait "$first_pid"
wait "$second_pid"
if ! (grep -q 'reserved' "$output_a" && grep -q 'budget_exhausted' "$output_b") &&
   ! (grep -q 'reserved' "$output_b" && grep -q 'budget_exhausted' "$output_a"); then
  echo 'Le riserve AI concorrenti hanno superato il budget' >&2
  exit 1
fi
run_strategy_update() {
  local operation_id="$1"
  local title="$2"
  docker exec "$container" psql -U postgres -d increment02test -v ON_ERROR_STOP=1 -At -c \
    "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000101',false); select public.apply_strategic_operation('$operation_id','strategy_update',jsonb_build_object('id','60000000-0000-0000-0000-000000000102','fields',jsonb_build_object('title','$title')),'{\"version\":1,\"fields\":{\"title\":\"Annual\"}}'::jsonb);"
}
run_strategy_update '40000000-0000-0000-0000-000000000201' 'Device A' > "$output_a" &
first_pid=$!
run_strategy_update '40000000-0000-0000-0000-000000000202' 'Device B' > "$output_b" &
second_pid=$!
wait "$first_pid"
wait "$second_pid"
if ! (grep -q 'applied' "$output_a" && grep -q 'field_conflict' "$output_b") &&
   ! (grep -q 'applied' "$output_b" && grep -q 'field_conflict' "$output_a"); then
  echo 'Le modifiche strategiche concorrenti non hanno segnalato il conflitto' >&2
  exit 1
fi
apply_sql_file increment02test supabase/migrations/20260101000010_daily_focus.sql
apply_sql_file increment02test supabase/tests/increment_06.sql
sprint_version="$(docker exec "$container" psql -U postgres -d increment02test -At -c "select sync_version from public.sprints where id='20000000-0000-0000-0000-000000000151'")"
task_version="$(docker exec "$container" psql -U postgres -d increment02test -At -c "select sync_version from public.activities where id='30000000-0000-0000-0000-000000000154'")"
child_version="$(docker exec "$container" psql -U postgres -d increment02test -At -c "select sync_version from public.activities where id='30000000-0000-0000-0000-000000000153'")"
run_inc6_transition() {
  local activity_id="$1" operation_id="$2" session_id="$3" target_version="$4"
  docker exec "$container" psql -U postgres -d increment02test -v ON_ERROR_STOP=1 -At -c \
    "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000151',false); select public.apply_offline_operation('$operation_id','transition',jsonb_build_object('activity_id','$activity_id','status','in_progress','at',clock_timestamp(),'new_session_id','$session_id','include_sprint_id','20000000-0000-0000-0000-000000000151'),jsonb_build_object('target_version',$target_version,'current_id',null,'current_session_id',null,'sprint_id',null,'active_sprint_id','20000000-0000-0000-0000-000000000151','active_sprint_version',$sprint_version));"
}
run_inc6_transition '30000000-0000-0000-0000-000000000154' '40000000-0000-0000-0000-000000000158' '50000000-0000-0000-0000-000000000158' "$task_version" > "$output_a" &
first_pid=$!
run_inc6_transition '30000000-0000-0000-0000-000000000153' '40000000-0000-0000-0000-000000000159' '50000000-0000-0000-0000-000000000159' "$child_version" > "$output_b" &
second_pid=$!
wait "$first_pid"
wait "$second_pid"
counts="$(docker exec "$container" psql -U postgres -d increment02test -At -c \
  "select (select count(*) from public.activities where owner_id='00000000-0000-0000-0000-000000000151' and status='in_progress'),(select count(*) from public.time_sessions where owner_id='00000000-0000-0000-0000-000000000151' and ended_at is null),(select count(*) from public.sync_receipts where operation_id in ('40000000-0000-0000-0000-000000000158','40000000-0000-0000-0000-000000000159'));")"
if [ "$counts" != '1|1|1' ]; then echo "Concorrenza Incremento 6 non valida: $counts" >&2; exit 1; fi
if ! (grep -q 'applied' "$output_a" && grep -q 'sprint_inclusion_required' "$output_b") &&
   ! (grep -q 'applied' "$output_b" && grep -q 'sprint_inclusion_required' "$output_a"); then
  echo 'La seconda inclusione concorrente non ha prodotto un conflitto esplicito' >&2
  exit 1
fi
apply_sql_file increment02legacy supabase/migrations/20260101000010_daily_focus.sql
apply_sql_file increment02test supabase/migrations/20260101000011_confirm_wip_switch.sql
apply_sql_file increment02test supabase/tests/bug_009.sql
apply_sql_file increment02legacy supabase/migrations/20260101000011_confirm_wip_switch.sql
apply_sql_file increment02legacy supabase/tests/increment_09_upgrade_before.sql
apply_sql_file increment02test supabase/migrations/20260101000012_refinement_ready.sql
apply_sql_file increment02test supabase/tests/increment_09.sql
apply_sql_file increment02test supabase/migrations/20260101000013_ready_whitespace.sql
apply_sql_file increment02test supabase/tests/bug_010.sql
apply_sql_file increment02test supabase/tests/increment_09_concurrency_fixture.sql
docker exec -e PGAPPNAME=increment09_refinement_update "$container" psql -U postgres -d increment02test -v ON_ERROR_STOP=1 -c \
  "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000191',false); begin; update public.activities set description=concat('Summary',chr(10),'Acceptance Criteria:',chr(10),chr(9)) where id='30000000-0000-0000-0000-000000000191'; select pg_sleep(2); commit;" > "$output_a" &
first_pid=$!
for attempt in $(seq 1 60); do
  updating="$(docker exec "$container" psql -U postgres -d increment02test -At -c \
    "select count(*) from pg_stat_activity where application_name='increment09_refinement_update' and wait_event='PgSleep';")"
  if [ "$updating" = 1 ]; then break; fi
  if [ "$attempt" -eq 60 ]; then echo 'Aggiornamento concorrente non avviato' >&2; exit 1; fi
  sleep 0.05
done
if docker exec "$container" psql -U postgres -d increment02test -v ON_ERROR_STOP=1 -c \
  "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000191',false); select public.add_sprint_activity('20000000-0000-0000-0000-000000000191','30000000-0000-0000-0000-000000000191');" > "$output_b" 2>&1; then
  echo 'Inserimento concorrente di Story non più Ready accettato' >&2; exit 1
fi
wait "$first_pid"
if ! grep -q 'Story da rifinire' "$output_b"; then
  echo 'Rifiuto concorrente privo del motivo Ready' >&2; exit 1
fi
counts="$(docker exec "$container" psql -U postgres -d increment02test -At -c \
  "select (select count(*) from public.sprint_activities where activity_id='30000000-0000-0000-0000-000000000191'),(select public.story_is_ready(description,estimate_points) from public.activities where id='30000000-0000-0000-0000-000000000191');")"
if [ "$counts" != '0|f' ]; then echo "Concorrenza Refinement/Sprint non valida: $counts" >&2; exit 1; fi
apply_sql_file increment02legacy supabase/migrations/20260101000012_refinement_ready.sql
apply_sql_file increment02legacy supabase/tests/increment_09_upgrade_after.sql
apply_sql_file increment02legacy supabase/tests/bug_010_upgrade_before.sql
apply_sql_file increment02legacy supabase/migrations/20260101000013_ready_whitespace.sql
apply_sql_file increment02legacy supabase/tests/bug_010_upgrade_after.sql
apply_sql_file increment02test supabase/migrations/20260101000014_sprint_review.sql
apply_sql_file increment02legacy supabase/migrations/20260101000014_sprint_review.sql
apply_sql_file increment02test supabase/tests/increment_10.sql
apply_sql_file increment02legacy supabase/tests/increment_10_upgrade.sql
apply_sql_file increment02test supabase/tests/increment_10_concurrency_fixture.sql
apply_sql_file increment02test supabase/tests/increment_10_guards.sql
run_review_finalize() {
  local operation_id="$1"
  docker exec "$container" psql -U postgres -d increment02test -v ON_ERROR_STOP=1 -At -c \
    "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000225',false); select public.apply_offline_operation('$operation_id','review_finalize',jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000225','content',p.content),jsonb_build_object('revision',1,'baseline',p.content->'baseline')) from public.review_test_payload p where sprint_id='20000000-0000-0000-0000-000000000225';"
}
run_review_finalize '40000000-0000-0000-0000-000000000225' > "$output_a" &
first_pid=$!
run_review_finalize '40000000-0000-0000-0000-000000000226' > "$output_b" &
second_pid=$!
wait "$first_pid"
wait "$second_pid"
if ! (grep -q 'applied' "$output_a" && grep -q 'review_sprint_changed' "$output_b") &&
   ! (grep -q 'applied' "$output_b" && grep -q 'review_sprint_changed' "$output_a"); then
  echo 'Concorrenza Review non risolta atomicamente' >&2; exit 1
fi
counts="$(docker exec "$container" psql -U postgres -d increment02test -At -c \
  "select (select count(*) from public.sprint_reviews where sprint_id='20000000-0000-0000-0000-000000000225'),(select count(*) from public.sync_receipts where operation_id in ('40000000-0000-0000-0000-000000000225','40000000-0000-0000-0000-000000000226'));")"
if [ "$counts" != '1|1' ]; then echo "Concorrenza Review invalida: $counts" >&2; exit 1; fi
if docker exec "$container" psql -U postgres -d increment02test -v ON_ERROR_STOP=1 -At -c \
  "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000226',false); select public.apply_offline_operation('40000000-0000-0000-0000-000000000227','review_finalize',jsonb_build_object('sprint_id',p.sprint_id,'content',p.content),jsonb_build_object('revision',1,'baseline',p.content->'baseline')) from public.review_test_payload p where sprint_id='20000000-0000-0000-0000-000000000226';" > "$output_a" 2>&1; then
  echo 'Adattamento invalido accettato' >&2; exit 1
fi
counts="$(docker exec "$container" psql -U postgres -d increment02test -At -c \
  "select (select lifecycle_state from public.sprints where id='20000000-0000-0000-0000-000000000226'),(select count(*) from public.sprint_reviews where sprint_id='20000000-0000-0000-0000-000000000226'),(select count(*) from public.sprint_review_drafts where sprint_id='20000000-0000-0000-0000-000000000226'),(select count(*) from public.sync_receipts where operation_id='40000000-0000-0000-0000-000000000227');")"
if [ "$counts" != 'active|0|1|0' ]; then echo "Rollback Review invalido: $counts" >&2; exit 1; fi
docker exec -e PGAPPNAME=increment10_concurrent_edit "$container" psql -U postgres -d increment02test -v ON_ERROR_STOP=1 -c \
  "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000231',false); begin; update public.activities set title='Modificato durante Review' where id='30000000-0000-0000-0000-000000000231'; select pg_sleep(2); commit;" > "$output_a" &
first_pid=$!
for attempt in $(seq 1 60); do
  updating="$(docker exec "$container" psql -U postgres -d increment02test -At -c \
    "select count(*) from pg_stat_activity where application_name='increment10_concurrent_edit' and wait_event='PgSleep';")"
  if [ "$updating" = 1 ]; then break; fi
  if [ "$attempt" -eq 60 ]; then echo 'Modifica attività concorrente non avviata' >&2; exit 1; fi
  sleep 0.05
done
docker exec "$container" psql -U postgres -d increment02test -v ON_ERROR_STOP=1 -At -c \
  "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000231',false); select public.apply_offline_operation('40000000-0000-0000-0000-000000000231','review_finalize',jsonb_build_object('sprint_id',p.sprint_id,'content',p.content),jsonb_build_object('revision',1,'baseline',p.content->'baseline')) from public.review_test_payload p where sprint_id='20000000-0000-0000-0000-000000000231';" > "$output_b"
wait "$first_pid"
if ! grep -q 'review_snapshot_changed' "$output_b"; then echo 'Review non ha rilevato modifica concorrente attività' >&2; exit 1; fi
counts="$(docker exec "$container" psql -U postgres -d increment02test -At -c \
  "select (select lifecycle_state from public.sprints where id='20000000-0000-0000-0000-000000000231'),(select count(*) from public.sprint_reviews where sprint_id='20000000-0000-0000-0000-000000000231'),(select count(*) from public.sync_receipts where operation_id='40000000-0000-0000-0000-000000000231');")"
if [ "$counts" != 'active|0|0' ]; then echo "Review concorrente invalida: $counts" >&2; exit 1; fi
apply_sql_file increment02test supabase/migrations/20260101000015_sprint_planning.sql
apply_sql_file increment02legacy supabase/migrations/20260101000015_sprint_planning.sql
apply_sql_file increment02test supabase/tests/increment_11.sql
apply_sql_file increment02test supabase/tests/increment_11_concurrency_fixture.sql
run_planning_activation() {
  local operation_id="$1" sprint_id="$2"
  docker exec "$container" psql -U postgres -d increment02test -v ON_ERROR_STOP=1 -At -c \
    "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000261',false); select public.apply_offline_operation('$operation_id','planning_activate',jsonb_build_object('content',p.content,'new_sprint_id','$sprint_id'),jsonb_build_object('revision',1,'baseline',p.content->'baseline')) from public.planning_test_payload p where owner_id='00000000-0000-0000-0000-000000000261';"
}
run_planning_activation '40000000-0000-0000-0000-000000000261' '20000000-0000-0000-0000-000000000261' > "$output_a" &
first_pid=$!
run_planning_activation '40000000-0000-0000-0000-000000000262' '20000000-0000-0000-0000-000000000262' > "$output_b" &
second_pid=$!
wait "$first_pid"
wait "$second_pid"
if ! (grep -q 'applied' "$output_a" && grep -q 'planning_draft_changed' "$output_b") &&
   ! (grep -q 'applied' "$output_b" && grep -q 'planning_draft_changed' "$output_a"); then
  echo 'Concorrenza Planning non risolta con una sola attivazione' >&2; exit 1
fi
counts="$(docker exec "$container" psql -U postgres -d increment02test -At -c \
  "select (select count(*) from public.sprints where owner_id='00000000-0000-0000-0000-000000000261' and lifecycle_state='active'),(select count(*) from public.sprint_plans where owner_id='00000000-0000-0000-0000-000000000261'),(select count(*) from public.sync_receipts where owner_id='00000000-0000-0000-0000-000000000261');")"
if [ "$counts" != '1|1|1' ]; then echo "Planning concorrente invalido: $counts" >&2; exit 1; fi
docker exec -e PGAPPNAME=increment11_ready_edit "$container" psql -U postgres -d increment02test -v ON_ERROR_STOP=1 -c \
  "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000263',false); begin; update public.activities set description=concat('Risultato',chr(10),'Acceptance Criteria:',chr(10),'-  ') where id='30000000-0000-0000-0000-000000000263'; select pg_sleep(2); commit;" > "$output_a" &
first_pid=$!
for attempt in $(seq 1 60); do
  updating="$(docker exec "$container" psql -U postgres -d increment02test -At -c \
    "select count(*) from pg_stat_activity where application_name='increment11_ready_edit' and wait_event='PgSleep';")"
  if [ "$updating" = 1 ]; then break; fi
  if [ "$attempt" -eq 60 ]; then echo 'Modifica Ready concorrente non avviata' >&2; exit 1; fi
  sleep 0.05
done
if docker exec "$container" psql -U postgres -d increment02test -v ON_ERROR_STOP=1 -At -c \
  "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000263',false); select public.apply_offline_operation('40000000-0000-0000-0000-000000000263','planning_activate',jsonb_build_object('content',p.content,'new_sprint_id','20000000-0000-0000-0000-000000000263'),jsonb_build_object('revision',1,'baseline',p.content->'baseline')) from public.planning_test_payload p where owner_id='00000000-0000-0000-0000-000000000263';" > "$output_b" 2>&1; then
  echo 'Attivazione concorrente con perdita Ready accettata' >&2; exit 1
fi
wait "$first_pid"
counts="$(docker exec "$container" psql -U postgres -d increment02test -At -c \
  "select (select count(*) from public.sprints where owner_id='00000000-0000-0000-0000-000000000263'),(select count(*) from public.sprint_plans where owner_id='00000000-0000-0000-0000-000000000263'),(select count(*) from public.sprint_planning_drafts where owner_id='00000000-0000-0000-0000-000000000263');")"
if [ "$counts" != '0|0|1' ]; then echo "Rollback Planning/Ready invalido: $counts" >&2; exit 1; fi
backup_file="$(mktemp)"
docker exec "$container" pg_dump -U postgres -d increment02test > "$backup_file"
docker exec "$container" createdb -U postgres increment11restore
docker exec -i "$container" psql -U postgres -d increment11restore -v ON_ERROR_STOP=1 -f - < "$backup_file" >/dev/null
unlink "$backup_file"
restored="$(docker exec "$container" psql -U postgres -d increment11restore -At -c \
  "select (select count(*) from public.sprint_plans),(select count(*) from public.sprint_replans),(select count(*) from public.sprints where lifecycle_state='active' and owner_id='00000000-0000-0000-0000-000000000261');")"
if [ "$restored" != '2|2|1' ]; then echo "Backup/ripristino Planning invalido: $restored" >&2; exit 1; fi
apply_sql_file increment02test supabase/migrations/20260101000016_sprint_retrospective.sql
apply_sql_file increment02legacy supabase/migrations/20260101000016_sprint_retrospective.sql
apply_sql_file increment02test supabase/tests/increment_12.sql
apply_sql_file increment02test supabase/tests/increment_12_concurrency_fixture.sql
run_retro_finalization() {
  local operation_id="$1"
  docker exec "$container" psql -U postgres -d increment02test -v ON_ERROR_STOP=1 -At -c \
    "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000272',false); select public.apply_offline_operation('$operation_id','retro_finalize',jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000272','content',p.content),jsonb_build_object('revision',1,'baseline',p.content->'baseline')) from public.retro_test_payload p;"
}
run_retro_finalization '40000000-0000-0000-0000-000000000276' > "$output_a" &
first_pid=$!
run_retro_finalization '40000000-0000-0000-0000-000000000277' > "$output_b" &
second_pid=$!
wait "$first_pid"
wait "$second_pid"
if ! (grep -q 'applied' "$output_a" && grep -q 'retro_draft_changed' "$output_b") &&
   ! (grep -q 'applied' "$output_b" && grep -q 'retro_draft_changed' "$output_a"); then
  echo 'Concorrenza Retro non risolta atomicamente' >&2; exit 1
fi
counts="$(docker exec "$container" psql -U postgres -d increment02test -At -c \
  "select (select count(*) from public.sprint_retrospectives where owner_id='00000000-0000-0000-0000-000000000272'),(select count(*) from public.sync_receipts where operation_id in ('40000000-0000-0000-0000-000000000276','40000000-0000-0000-0000-000000000277'));")"
if [ "$counts" != '1|1' ]; then echo "Concorrenza Retro invalida: $counts" >&2; exit 1; fi
backup_file="$(mktemp)"
docker exec "$container" pg_dump -U postgres -d increment02test > "$backup_file"
docker exec "$container" createdb -U postgres increment12restore
docker exec -i "$container" psql -U postgres -d increment12restore -v ON_ERROR_STOP=1 -f - < "$backup_file" >/dev/null
unlink "$backup_file"
restored="$(docker exec "$container" psql -U postgres -d increment12restore -At -c \
  "select (select count(*) from public.sprint_retrospectives where owner_id in ('00000000-0000-0000-0000-000000000271','00000000-0000-0000-0000-000000000272')),(select count(*) from public.retro_improvements where owner_id='00000000-0000-0000-0000-000000000271');")"
if [ "$restored" != '2|1' ]; then echo "Backup/ripristino Retro invalido: $restored" >&2; exit 1; fi
apply_sql_file increment02test supabase/tests/increment_12_lifecycle.sql
apply_sql_file increment02test supabase/tests/increment_15_before.sql
apply_sql_file increment02test supabase/migrations/20260101000017_story_subtasks_values.sql
apply_sql_file increment02test supabase/tests/increment_15.sql
echo 'Migrazioni, integrazione, RLS/RPC, upgrade legacy e concorrenza: OK'
