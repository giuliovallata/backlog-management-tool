-- Public API access to activities still requires the row-level policies
-- created in the previous migration. Safe to run again after a manual grant.
grant select, insert, update, delete
on table public.activities
to authenticated;

revoke truncate, references, trigger
on table public.activities
from authenticated;
