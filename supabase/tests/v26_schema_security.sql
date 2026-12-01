-- Static catalog/security fixture for an isolated database after the V26
-- migration. Test rows and deliberate failures are rollback-only. Not run here.
begin;
do $$
declare t text;
 role_name text;
begin
 foreach t in array array[
  'v26_admin_identities','v26_client_accounts','v26_client_memberships','v26_invitation_projects',
  'v26_published_revisions','v26_invitation_quotas','v26_registered_guests','v26_guest_tokens',
  'v26_guest_distribution_status','v26_admin_quota_adjustments','v26_audit_events'
 ] loop
  if to_regclass('public.'||t) is null then raise exception 'Missing table %',t; end if;
  if not (select relrowsecurity from pg_class where oid=to_regclass('public.'||t)) then raise exception 'RLS disabled on %',t; end if;
  foreach role_name in array array['anon','authenticated'] loop
   if exists(select 1 from pg_roles where rolname=role_name) and
      has_table_privilege(role_name,'public.'||t,'SELECT,INSERT,UPDATE,DELETE') then
    raise exception 'Browser grant present on % for %',t,role_name;
   end if;
  end loop;
 end loop;
 if exists(select 1 from pg_roles where rolname='service_role') and
    has_table_privilege('service_role','public.v26_guest_tokens','SELECT,INSERT,UPDATE,DELETE') then raise exception 'Direct token table grant'; end if;
end $$;

-- V25 compatibility: the legacy schema is only observed, never altered.
do $$
declare t text;
begin
 foreach t in array array['amplop_weddings','amplop_drafts','amplop_orders','amplop_publications','amplop_publication_versions','amplop_guests','amplop_rsvps'] loop
  if to_regclass('public.'||t) is null then raise exception 'Historical V25 structure missing: %',t; end if;
 end loop;
end $$;

do $$
 declare admin_id uuid; account_a uuid; account_b uuid; member_a uuid; member_b uuid; member_c uuid; member_d uuid;
 p1 uuid; p2 uuid; r uuid; g uuid; g2 uuid; g3 uuid; d bytea;
begin
 insert into public.v26_admin_identities(auth_user_id) values(gen_random_uuid()) returning id into admin_id;
 insert into public.v26_client_accounts default values returning id into account_a;
 insert into public.v26_invitation_projects(account_id,order_reference,site_key)
  values(account_a,'fixture-order-a','fixture-a') returning id into p1;
 insert into public.v26_client_accounts default values returning id into account_b;
 insert into public.v26_invitation_projects(account_id,order_reference,site_key)
  values(account_b,'fixture-order-b','fixture-b') returning id into p2;
 insert into public.v26_client_memberships(account_id,auth_user_id) values(account_a,gen_random_uuid()) returning id into member_a;
 insert into public.v26_client_memberships(account_id,auth_user_id) values(account_a,gen_random_uuid()) returning id into member_b;
 insert into public.v26_client_memberships(account_id,auth_user_id) values(account_b,gen_random_uuid()) returning id into member_c;
 -- A closed member can reactivate when a slot is still vacant.
 update public.v26_client_memberships set status='closed' where id=member_b;
 update public.v26_client_memberships set status='active' where id=member_b;
 update public.v26_client_memberships set status='closed' where id=member_b;
 insert into public.v26_client_memberships(account_id,auth_user_id) values(account_a,gen_random_uuid()) returning id into member_d;
 begin
  update public.v26_client_memberships set status='active' where id=member_b;
  raise exception 'Membership reactivation exceeded cap';
 exception when check_violation then null; end;
 begin
  update public.v26_client_memberships set account_id=account_a where id=member_c;
  raise exception 'Membership account move exceeded cap';
 exception when check_violation then null; end;
 insert into public.v26_published_revisions(project_id,revision,content_snapshot,content_sha256,published_by)
  values(p1,1,'{}',decode(repeat('a',64),'hex'),admin_id) returning id into r;
 update public.v26_invitation_projects set active_revision_id=r where id=p1;
 insert into public.v26_invitation_quotas(project_id,granted_slots,issued_slots) values(p1,2,1);
 insert into public.v26_registered_guests(project_id,display_name,normalized_name) values(p1,'Fictional Guest','fictional guest') returning id into g;
 insert into public.v26_registered_guests(project_id,display_name,normalized_name) values(p1,'Digest Fixture Guest','digest fixture guest') returning id into g3;
 insert into public.v26_guest_tokens(guest_id,project_id,lookup_hmac_sha256,token_ciphertext,encryption_key_version,encryption_nonce)
  values(g,p1,decode(repeat('b',64),'hex'),decode(repeat('c',64),'hex'),1,decode(repeat('d',24),'hex'));
 d:=decode(repeat('b',64),'hex');
 begin
  insert into public.v26_guest_tokens(guest_id,project_id,lookup_hmac_sha256,token_ciphertext,encryption_key_version,encryption_nonce)
   values(g3,p1,d,decode(repeat('c',64),'hex'),1,decode(repeat('d',24),'hex'));
  raise exception 'Duplicate digest accepted';
 exception when unique_violation then null; end;
 begin
  insert into public.v26_invitation_quotas(project_id,granted_slots,issued_slots) values(p2,0,1);
  raise exception 'Invalid quota accepted';
 exception when check_violation then null; end;
 begin
  update public.v26_invitation_quotas set granted_slots=1,issued_slots=0 where project_id=p1;
  raise exception 'Issued slots decreased';
 exception when check_violation then null; end;
 begin
  update public.v26_invitation_projects set active_revision_id=r where id=p2;
  raise exception 'Cross-project publication accepted';
 exception when foreign_key_violation then null; end;
 insert into public.v26_registered_guests(project_id,display_name,normalized_name)
  values(p2,'Second Fictional Guest','second fictional guest') returning id into g2;
 begin
  insert into public.v26_guest_tokens(guest_id,project_id,lookup_hmac_sha256,token_ciphertext,encryption_key_version,encryption_nonce)
   values(g2,p1,decode(repeat('e',64),'hex'),decode(repeat('c',64),'hex'),1,decode(repeat('d',24),'hex'));
  raise exception 'Cross-project token accepted';
 exception when foreign_key_violation then null; end;
 begin
  insert into public.v26_guest_distribution_status(guest_id,project_id,account_id,status,sent_at,sent_by)
   values(g,p1,account_a,'sent',now(),member_c);
  raise exception 'Cross-account distribution actor accepted';
 exception when foreign_key_violation then null; end;
 begin
  update public.v26_invitation_projects set active_revision_id=gen_random_uuid() where id=p2;
  raise exception 'Invalid publication reference accepted';
 exception when foreign_key_violation then null; end;
end $$;
rollback;