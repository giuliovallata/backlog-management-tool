-- Existing 00006 installation with an actual provider charge above its reserve.
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000097');
insert into public.authorized_users(user_id) values ('00000000-0000-0000-0000-000000000097');
set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
do $$ declare v jsonb; begin
  v := public.reserve_ai_usage('40000000-0000-0000-0000-000000000097',
    '00000000-0000-0000-0000-000000000097','preview','text','mock',100000);
  if v->>'status'<>'reserved' then raise exception 'Pre-upgrade reserve failed'; end if;
  perform public.finish_ai_usage('40000000-0000-0000-0000-000000000097',120000,false);
end $$;
reset role;
