-- V26.5.1C guest operations. Additive only; owner must review and run in isolated staging.
begin;

alter table public.v26_guest_tokens
  add column revoked_by_membership_id uuid references public.v26_client_memberships(id) on delete restrict;
alter table public.v26_guest_tokens drop constraint v26_guest_tokens_check;
alter table public.v26_guest_tokens drop constraint v26_guest_tokens_check1;
alter table public.v26_guest_tokens
  add constraint v26_guest_token_single_revoker check(num_nonnulls(revoked_by,revoked_by_membership_id)<=1),
  add constraint v26_guest_token_revocation_actor check((revoked_at is null)=(num_nonnulls(revoked_by,revoked_by_membership_id)=0)),
  add constraint v26_guest_token_expiry check(expires_at is null or expires_at>created_at);

create function public.v26_guest_list(p_actor uuid,p_project uuid)
returns table(guest_id uuid,display_name text,whatsapp_number text,status text,row_version bigint,created_at timestamptz,distribution_status text,sent_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
  if not exists(
    select 1 from public.v26_client_memberships m
    join public.v26_client_accounts a on a.id=m.account_id
    join public.v26_invitation_projects p on p.account_id=a.id
    where m.id=p_actor and m.status='active' and a.status='active'
      and p.id=p_project and p.status in ('draft','published')
      and (p.expires_at is null or p.expires_at>now())
  ) then raise exception 'Unavailable' using errcode='28000'; end if;
  return query
    select g.id,g.display_name,g.whatsapp_number,g.status,g.row_version,g.created_at,d.status,d.sent_at
    from public.v26_registered_guests g
    join public.v26_invitation_projects p on p.id=g.project_id
    left join public.v26_guest_distribution_status d on d.guest_id=g.id and d.project_id=g.project_id
    where g.project_id=p_project and g.status='active' and (p.expires_at is null or p.expires_at>now())
    order by g.created_at desc,g.id;
end $$;

create function public.v26_guest_register(p_actor uuid,p_project uuid,p_name text,p_phone text,p_digest bytea,p_ciphertext bytea,p_key_version smallint,p_nonce bytea,p_guest_id uuid,p_token_id uuid)
returns table(guest_id uuid,token_id uuid,issued_slots integer,granted_slots integer)
language plpgsql security definer set search_path='' as $$
declare q public.v26_invitation_quotas%rowtype; n text; g uuid; t uuid; account uuid;
begin
  if p_actor is null or p_project is null or p_guest_id is null or p_token_id is null
    or p_key_version is null or p_name is null or length(btrim(p_name)) not between 1 and 160
    or p_name<>normalize(p_name,NFC) or p_name ~ '[[:cntrl:]]'
    or (p_phone is not null and p_phone !~ '^[+][1-9][0-9]{1,14}$')
    or p_digest is null or octet_length(p_digest)<>32
    or p_ciphertext is null or octet_length(p_ciphertext) not between 28 and 512
    or p_nonce is null or octet_length(p_nonce) not between 12 and 32
    or p_key_version not between 1 and 32767 then
    raise exception 'Invalid guest input' using errcode='22023';
  end if;
  select m.account_id into account
  from public.v26_client_memberships m
  join public.v26_client_accounts a on a.id=m.account_id
  join public.v26_invitation_projects p on p.account_id=a.id
  where m.id=p_actor and m.status='active' and a.status='active'
    and p.id=p_project and p.status in ('draft','published')
    and (p.expires_at is null or p.expires_at>now())
  for update of m,a,p;
  if account is null then raise exception 'Unavailable' using errcode='28000'; end if;
  select quota.* into q from public.v26_invitation_quotas as quota
    where quota.project_id=p_project for update of quota;
  if not found then raise exception 'Unavailable' using errcode='P0002'; end if;
  if q.issued_slots>=q.granted_slots then raise exception 'Quota exhausted' using errcode='23514'; end if;
  n:=lower(btrim(normalize(p_name,NFC)));
  insert into public.v26_registered_guests(id,project_id,display_name,normalized_name,whatsapp_number)
    values(p_guest_id,p_project,btrim(p_name),n,p_phone) returning id into g;
  insert into public.v26_guest_tokens(id,guest_id,project_id,lookup_hmac_sha256,token_ciphertext,encryption_key_version,encryption_nonce)
    values(p_token_id,g,p_project,p_digest,p_ciphertext,p_key_version,p_nonce) returning id into t;
  insert into public.v26_guest_distribution_status(guest_id,project_id,account_id) values(g,p_project,account);
  update public.v26_invitation_quotas as quota
    set issued_slots=quota.issued_slots+1,version=quota.version+1,updated_at=now()
    where quota.project_id=p_project returning quota.* into q;
  insert into public.v26_audit_events(actor_membership_id,project_id,action,entity_type,entity_id)
    values(p_actor,p_project,'guest.register','guest',g);
  return query select g,t,q.issued_slots,q.granted_slots;
end $$;

create function public.v26_guest_update(p_actor uuid,p_project uuid,p_guest uuid,p_version bigint,p_name text,p_phone text)
returns bigint language plpgsql security definer set search_path='' as $$
declare next_version bigint;
begin
  if p_actor is null or p_project is null or p_guest is null or p_version is null
    or p_name is null or length(btrim(p_name)) not between 1 and 160
    or p_name<>normalize(p_name,NFC) or p_name ~ '[[:cntrl:]]'
    or (p_phone is not null and p_phone !~ '^[+][1-9][0-9]{1,14}$') then
    raise exception 'Invalid guest input' using errcode='22023';
  end if;
  perform 1 from public.v26_client_memberships m
    join public.v26_client_accounts a on a.id=m.account_id
    join public.v26_invitation_projects p on p.account_id=a.id
    where m.id=p_actor and m.status='active' and a.status='active'
      and p.id=p_project and p.status in ('draft','published')
      and (p.expires_at is null or p.expires_at>now())
    for update of m,a,p;
  if not found then raise exception 'Unavailable' using errcode='28000'; end if;
  update public.v26_registered_guests as guest
    set display_name=btrim(p_name),normalized_name=lower(btrim(normalize(p_name,NFC))),
      whatsapp_number=p_phone,row_version=guest.row_version+1,updated_at=now()
    where guest.id=p_guest and guest.project_id=p_project and guest.status='active'
      and guest.row_version=p_version returning guest.row_version into next_version;
  if not found then raise exception 'Unavailable or version conflict' using errcode='P0002'; end if;
  insert into public.v26_audit_events(actor_membership_id,project_id,action,entity_type,entity_id)
    values(p_actor,p_project,'guest.update','guest',p_guest);
  return next_version;
end $$;

create function public.v26_guest_revoke(p_actor uuid,p_project uuid,p_guest uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_actor is null or p_project is null or p_guest is null then raise exception 'Unavailable' using errcode='28000'; end if;
  perform 1 from public.v26_client_memberships m
    join public.v26_client_accounts a on a.id=m.account_id
    join public.v26_invitation_projects p on p.account_id=a.id
    where m.id=p_actor and m.status='active' and a.status='active'
      and p.id=p_project and p.status in ('draft','published')
      and (p.expires_at is null or p.expires_at>now())
    for update of m,a,p;
  if not found then raise exception 'Unavailable' using errcode='28000'; end if;
  update public.v26_guest_tokens as tok
    set revoked_at=now(),revoked_by_membership_id=p_actor
    where tok.guest_id=p_guest and tok.project_id=p_project and tok.revoked_at is null;
  if not found then raise exception 'Unavailable' using errcode='P0002'; end if;
  update public.v26_registered_guests as guest
    set status='revoked',updated_at=now(),row_version=guest.row_version+1
    where guest.id=p_guest and guest.project_id=p_project and guest.status='active';
  insert into public.v26_audit_events(actor_membership_id,project_id,action,entity_type,entity_id)
    values(p_actor,p_project,'guest.revoke','guest',p_guest);
  return true;
end $$;

create function public.v26_guest_sent(p_actor uuid,p_project uuid,p_guest uuid,p_sent boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare account uuid;
begin
  if p_actor is null or p_project is null or p_guest is null or p_sent is null then raise exception 'Invalid guest input' using errcode='22023'; end if;
  select m.account_id into account from public.v26_client_memberships m
    join public.v26_client_accounts a on a.id=m.account_id
    join public.v26_invitation_projects p on p.account_id=a.id
    where m.id=p_actor and m.status='active' and a.status='active'
      and p.id=p_project and p.status in ('draft','published')
      and (p.expires_at is null or p.expires_at>now())
    for update of m,a,p;
  if account is null or not exists(select 1 from public.v26_registered_guests where id=p_guest and project_id=p_project and status='active') then raise exception 'Unavailable' using errcode='P0002'; end if;
  update public.v26_guest_distribution_status as distribution
    set status=case when p_sent then 'sent' else 'unsent' end,
      sent_at=case when p_sent then now() else null end,
      sent_by=case when p_sent then p_actor else null end,updated_at=now()
    where distribution.guest_id=p_guest and distribution.project_id=p_project and distribution.account_id=account;
  if not found then raise exception 'Unavailable' using errcode='P0002'; end if;
  insert into public.v26_audit_events(actor_membership_id,project_id,action,entity_type,entity_id)
    values(p_actor,p_project,case when p_sent then 'guest.mark_sent' else 'guest.mark_unsent' end,'guest',p_guest);
  return true;
end $$;

create function public.v26_guest_retrieve_token(p_actor uuid,p_project uuid,p_guest uuid)
returns table(token_id uuid,guest_id uuid,project_id uuid,token_ciphertext bytea,encryption_key_version smallint,encryption_nonce bytea)
language plpgsql security definer set search_path='' as $$
begin
  if p_actor is null or p_project is null or p_guest is null then raise exception 'Unavailable' using errcode='28000'; end if;
  perform 1 from public.v26_client_memberships m
    join public.v26_client_accounts a on a.id=m.account_id
    join public.v26_invitation_projects p on p.account_id=a.id
    where m.id=p_actor and m.status='active' and a.status='active'
      and p.id=p_project and p.status='published' and p.active_revision_id is not null
      and (p.expires_at is null or p.expires_at>now())
    for update of m,a,p;
  if not found then raise exception 'Unavailable' using errcode='28000'; end if;
  return query update public.v26_guest_tokens as tok set last_retrieved_at=now()
    where tok.guest_id=p_guest and tok.project_id=p_project and tok.revoked_at is null
      and (tok.expires_at is null or tok.expires_at>now())
      and exists(select 1 from public.v26_registered_guests as guest where guest.id=tok.guest_id and guest.project_id=tok.project_id and guest.status='active')
      and exists(select 1 from public.v26_invitation_projects as project where project.id=tok.project_id and project.status='published' and project.active_revision_id is not null and (project.expires_at is null or project.expires_at>now()))
    returning tok.id as token_id,tok.guest_id as guest_id,tok.project_id as project_id,tok.token_ciphertext as token_ciphertext,tok.encryption_key_version as encryption_key_version,tok.encryption_nonce as encryption_nonce;
  if not found then raise exception 'Unavailable' using errcode='P0002'; end if;
  insert into public.v26_audit_events(actor_membership_id,project_id,action,entity_type,entity_id)
    values(p_actor,p_project,'guest.token_retrieved','guest',p_guest);
end $$;

revoke all on function public.v26_guest_list(uuid,uuid),public.v26_guest_register(uuid,uuid,text,text,bytea,bytea,smallint,bytea,uuid,uuid),public.v26_guest_update(uuid,uuid,uuid,bigint,text,text),public.v26_guest_revoke(uuid,uuid,uuid),public.v26_guest_sent(uuid,uuid,uuid,boolean),public.v26_guest_retrieve_token(uuid,uuid,uuid) from public,anon,authenticated;
grant usage on schema public to service_role;
grant execute on function public.v26_guest_list(uuid,uuid),public.v26_guest_register(uuid,uuid,text,text,bytea,bytea,smallint,bytea,uuid,uuid),public.v26_guest_update(uuid,uuid,uuid,bigint,text,text),public.v26_guest_revoke(uuid,uuid,uuid),public.v26_guest_sent(uuid,uuid,uuid,boolean),public.v26_guest_retrieve_token(uuid,uuid,uuid) to service_role;
commit;