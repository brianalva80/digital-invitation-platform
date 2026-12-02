-- Owner-run only in isolated staging after the guest-engine migration.
-- Requires two SQL editor sessions and committed synthetic setup.
-- Session A setup: create a fresh fixture using the block below; record its
-- returned actor/project IDs, then commit. Never reuse these IDs for real rows.
begin;
with account as (
  insert into public.v26_client_accounts default values returning id
), membership as (
  insert into public.v26_client_memberships(account_id,auth_user_id)
  select id,gen_random_uuid() from account returning id,account_id
), project as (
  insert into public.v26_invitation_projects(account_id,order_reference,site_key,status)
  select account_id,'race-'||gen_random_uuid(),'race-'||replace(gen_random_uuid()::text,'-',''),'published'
  from membership returning id,account_id
), quota as (
  insert into public.v26_invitation_quotas(project_id,granted_slots) select id,1 from project
  returning project_id,granted_slots,issued_slots
)
select membership.id as fixture_actor, project.id as fixture_project,
       quota.granted_slots, quota.issued_slots
from membership join project on project.account_id=membership.account_id
join quota on quota.project_id=project.id;
commit;

-- Copy the returned actor/project IDs into both sessions. Session A call:
-- begin;
-- select * from public.v26_guest_register(
--   'ACTOR_UUID'::uuid,'PROJECT_UUID'::uuid,'Synthetic concurrent A',null,
--   decode(repeat('a',64),'hex'),decode(repeat('b',64),'hex'),1::smallint,
--   decode(repeat('c',24),'hex'),
--   '10000000-0000-4000-8000-000000000001'::uuid,
--   '10000000-0000-4000-8000-000000000002'::uuid);
-- Leave Session A uncommitted. In Session B run:
-- begin;
-- select * from public.v26_guest_register(
--   'ACTOR_UUID'::uuid,'PROJECT_UUID'::uuid,'Synthetic concurrent B',null,
--   decode(repeat('d',64),'hex'),decode(repeat('e',64),'hex'),1::smallint,
--   decode(repeat('f',24),'hex'),
--   '20000000-0000-4000-8000-000000000001'::uuid,
--   '20000000-0000-4000-8000-000000000002'::uuid);
-- B must block on the quota row. Commit A; B must fail with SQLSTATE 23514.
-- Roll back B. If A is aborted instead, B may succeed; use fresh fixture IDs
-- and repeat. The two sessions must never share guest/token UUIDs.

-- Postcondition (owner fills the two fixture IDs): issued=granted=1, one guest,
-- one token, one distribution row, and one guest.register audit event. Check
-- that Session B's distinct IDs have no rows. Clean only this fixture after
-- reviewing all FK references; use rollback-safe FK order.