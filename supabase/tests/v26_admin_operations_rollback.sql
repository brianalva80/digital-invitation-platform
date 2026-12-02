-- Batch 1B contract fixture. Requires 202612030001 in isolated staging and a disposable
-- active admin identity supplied by the owner. Entire fixture rolls back.
begin;
do $$
declare
 admin_id uuid;
 auth_id uuid := gen_random_uuid();
 req uuid := gen_random_uuid();
 created record;
 summary record;
 q record;
 project_id uuid;
 account_id uuid;
begin
 select id into admin_id from public.v26_admin_identities where status='active' limit 1;
 if admin_id is null then raise exception 'Fixture requires an isolated active admin identity'; end if;
 begin
  perform * from public.v26_admin_list_accounts(gen_random_uuid());
  raise exception 'Inactive/unknown admin actor unexpectedly succeeded';
 exception when sqlstate '28000' then null; end;
 select * into created from public.v26_admin_create_project(admin_id,auth_id,'FIXTURE-1','fixture-admin-1','secret-letter',4,req);
 account_id:=created.account_id; project_id:=created.project_id;
 if account_id is null or project_id is null or created.membership_id is null then raise exception 'Provisioning did not return complete bindings'; end if;
 select * into created from public.v26_admin_create_project(admin_id,auth_id,'FIXTURE-1','fixture-admin-1','secret-letter',4,req);
 if created.project_id<>project_id then raise exception 'Request retry was not idempotent'; end if;
 select * into summary from public.v26_client_project_summary(created.membership_id);
 if summary.granted_slots<>4 or summary.remaining_slots<>4 then raise exception 'Client summary scope/count incorrect'; end if;
 select * into q from public.v26_admin_adjust_quota(admin_id,project_id,3,'fixture increase',gen_random_uuid());
 if q.granted_slots<>7 then raise exception 'Quota increase failed'; end if;
 select * into q from public.v26_admin_adjust_quota(admin_id,project_id,-7,'fixture invalid reduction',gen_random_uuid());
 raise exception 'Quota reduction below issued slots unexpectedly succeeded';
exception when check_violation then
 if project_id is null then raise; end if;
 if not exists(select 1 from public.v26_admin_quota_adjustments a where a.project_id=project_id and a.delta=3) then raise exception 'Quota increase audit missing'; end if;
 if not exists(select 1 from public.v26_audit_events e where e.project_id=project_id and e.action='admin.project.create') then raise exception 'Provision audit missing'; end if;
 perform public.v26_admin_set_status(admin_id,account_id,'suspended',gen_random_uuid());
 begin
  perform * from public.v26_client_project_summary(created.membership_id);
  raise exception 'Suspended client summary unexpectedly succeeded';
 exception when sqlstate '28000' then null; end;
end $$;
rollback;