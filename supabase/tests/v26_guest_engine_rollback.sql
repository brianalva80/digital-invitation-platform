-- Owner-run only after the reviewed guest-engine migration in isolated staging.
-- Synthetic rows and successful writes are rolled back at the end.
begin;
do $$
declare
  v_account uuid := gen_random_uuid();
  v_actor uuid := gen_random_uuid(); v_other_actor uuid := gen_random_uuid();
  v_project uuid := gen_random_uuid(); v_other_project uuid := gen_random_uuid();
  v_guest uuid := gen_random_uuid(); v_token uuid := gen_random_uuid();
  v_other_guest uuid := gen_random_uuid(); v_other_token uuid := gen_random_uuid();
  v_row_version bigint; v_rows integer; v_issued integer;
begin
  if to_regprocedure('public.v26_guest_register(uuid,uuid,text,text,bytea,bytea,smallint,bytea,uuid,uuid)') is null then
    raise exception 'Guest registration RPC missing';
  end if;

  insert into public.v26_client_accounts(id) values(v_account);
  insert into public.v26_client_memberships(id,account_id,auth_user_id) values(v_actor,v_account,gen_random_uuid());
  insert into public.v26_invitation_projects(id,account_id,order_reference,site_key,status)
    values(v_project,v_account,'fixture-'||v_project,'fixture-'||replace(v_project::text,'-',''),'published');
  insert into public.v26_invitation_quotas(project_id,granted_slots) values(v_project,1);
  v_account:=gen_random_uuid();
  insert into public.v26_client_accounts(id) values(v_account);
  insert into public.v26_client_memberships(id,account_id,auth_user_id) values(v_other_actor,v_account,gen_random_uuid());
  insert into public.v26_invitation_projects(id,account_id,order_reference,site_key,status)
    values(v_other_project,v_account,'fixture-'||v_other_project,'fixture-'||replace(v_other_project::text,'-',''),'published');
  insert into public.v26_invitation_quotas(project_id,granted_slots) values(v_other_project,1);

  -- Successful atomic registration and explicit smallint cast for SQL fixtures.
  perform * from public.v26_guest_register(v_actor,v_project,'Fixture Guest',null,
    decode(repeat('a',64),'hex'),decode(repeat('b',64),'hex'),1::smallint,
    decode(repeat('c',24),'hex'),v_guest,v_token);
  select issued_slots into v_issued from public.v26_invitation_quotas where project_id=v_project;
  if v_issued<>1 then raise exception 'Registration did not issue exactly one slot'; end if;

  -- Scoped retrieval/list, optimistic edit, status changes, and token continuity.
  select count(*) into v_rows from public.v26_guest_list(v_actor,v_project) where guest_id=v_guest;
  if v_rows<>1 then raise exception 'Registered guest was not retrievable'; end if;
  select row_version into v_row_version from public.v26_registered_guests where id=v_guest;
  perform public.v26_guest_update(v_actor,v_project,v_guest,v_row_version,'Edited Fixture',null);
  select count(*) into v_rows from public.v26_guest_list(v_actor,v_project) where guest_id=v_guest and display_name='Edited Fixture';
  if v_rows<>1 then raise exception 'Guest edit failed'; end if;
  select count(*) into v_rows from public.v26_guest_retrieve_token(v_actor,v_project,v_guest);
  if v_rows<>1 then raise exception 'Token retrieval failed'; end if;
  perform public.v26_guest_sent(v_actor,v_project,v_guest,true);
  perform public.v26_guest_sent(v_actor,v_project,v_guest,false);

  -- Authorization rejection for another project and invalid/null inputs.
  begin
    perform * from public.v26_guest_register(v_actor,v_other_project,'Unauthorized',null,
      decode(repeat('d',64),'hex'),decode(repeat('e',64),'hex'),1::smallint,
      decode(repeat('f',24),'hex'),v_other_guest,v_other_token);
    raise exception 'Cross-project registration unexpectedly succeeded';
  exception when sqlstate '28000' then null; end;
  begin
    perform * from public.v26_guest_register(null,v_project,'Null actor',null,
      decode(repeat('a',64),'hex'),decode(repeat('b',64),'hex'),1::smallint,
      decode(repeat('c',24),'hex'),gen_random_uuid(),gen_random_uuid());
    raise exception 'Null actor unexpectedly accepted';
  exception when sqlstate '22023' then null; end;
  begin
    perform * from public.v26_guest_register(v_actor,v_project,'Null key version',null,
      decode(repeat('a',64),'hex'),decode(repeat('b',64),'hex'),null::smallint,
      decode(repeat('c',24),'hex'),gen_random_uuid(),gen_random_uuid());
    raise exception 'Null key version unexpectedly accepted';
  exception when sqlstate '22023' then null; end;

  -- Quota exhaustion: function call must leave no partial rows or audit events.
  v_other_guest:=gen_random_uuid(); v_other_token:=gen_random_uuid();
  begin
    perform * from public.v26_guest_register(v_actor,v_project,'Over quota',null,
      decode(repeat('1',64),'hex'),decode(repeat('2',64),'hex'),1::smallint,
      decode(repeat('3',24),'hex'),v_other_guest,v_other_token);
    raise exception 'Quota exhaustion was not rejected';
  exception when check_violation then null; end;
  if exists(select 1 from public.v26_registered_guests where id=v_other_guest)
     or exists(select 1 from public.v26_guest_tokens where id=v_other_token) then
    raise exception 'Failed registration left partial rows';
  end if;

  if not public.v26_guest_revoke(v_actor,v_project,v_guest) then raise exception 'Revocation failed'; end if;
  if exists(select 1 from public.v26_guest_retrieve_token(v_actor,v_project,v_guest)) then raise exception 'Revoked token retrieved'; end if;
  if exists(select 1 from public.v26_guest_list(v_actor,v_project) where guest_id=v_guest) then raise exception 'Revoked guest listed as active'; end if;
  if (select issued_slots from public.v26_invitation_quotas where project_id=v_project)<>1 then raise exception 'Revocation recycled an issued slot'; end if;
  if not exists(select 1 from public.v26_audit_events where project_id=v_project and action='guest.register' and entity_id=v_guest)
     or not exists(select 1 from public.v26_audit_events where project_id=v_project and action='guest.revoke' and entity_id=v_guest) then
    raise exception 'Expected audit events missing';
  end if;
end $$;
rollback;