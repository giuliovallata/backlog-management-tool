select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000272',false);
create table public.retro_test_payload as select jsonb_build_object('baseline',public.retro_baseline('20000000-0000-0000-0000-000000000272'),
  'answers',jsonb_build_array(jsonb_build_object('text','Funzionato','none',false),jsonb_build_object('text','Problema','none',false),jsonb_build_object('text','Migliorare','none',false)),
  'unrecorded','','verification',null,'new_action',null,'no_action_reason','Nessuna azione utile ora') as content;
grant select on public.retro_test_payload to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000272',false);
select public.apply_offline_operation('40000000-0000-0000-0000-000000000275','retro_save',jsonb_build_object('sprint_id','20000000-0000-0000-0000-000000000272','content',content),'{"revision":0}') from public.retro_test_payload;
reset role;
