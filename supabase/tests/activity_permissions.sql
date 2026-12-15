-- Run as a database administrator after both Increment 1 migrations.
do $$
declare permission text;
begin
  foreach permission in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
    if not has_table_privilege('authenticated', 'public.activities', permission) then
      raise exception 'Missing authenticated permission: %', permission;
    end if;
  end loop;
  foreach permission in array array['TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
    if has_table_privilege('authenticated', 'public.activities', permission) then
      raise exception 'Unexpected authenticated permission: %', permission;
    end if;
  end loop;
  if not (select relrowsecurity from pg_class where oid = 'public.activities'::regclass) then
    raise exception 'RLS must remain enabled on activities';
  end if;
end $$;
