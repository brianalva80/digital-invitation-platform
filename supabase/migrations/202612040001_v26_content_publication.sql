-- AMPLOP V26 Batch 2A/2B publication, media and guest resolution. Additive only;
-- owner review/manual staging execution required.
begin;

-- Widen the applied base snapshot cap without editing its historical migration.
alter table public.v26_published_revisions drop constraint v26_published_revisions_content_snapshot_check;
alter table public.v26_published_revisions add constraint v26_published_revisions_content_snapshot_check
 check(jsonb_typeof(content_snapshot)='object' and octet_length(content_snapshot::text)<=1000000);

create table public.v26_invitation_drafts (
 project_id uuid primary key references public.v26_invitation_projects(id) on delete restrict,
 content jsonb not null check(jsonb_typeof(content)='object' and octet_length(content::text)<=12000000),
 version bigint not null default 1 check(version>0),
 updated_by uuid not null references public.v26_admin_identities(id) on delete restrict,
 updated_at timestamptz not null default now()
);
create table public.v26_invitation_media (
 project_id uuid not null references public.v26_invitation_projects(id) on delete restrict,
 object_key text not null unique check(length(object_key) between 1 and 512),
 media_kind text not null check(media_kind in ('image','audio')),
 content_type text not null check(content_type in ('image/webp','audio/mpeg','audio/wav','audio/ogg','audio/mp4')),
 byte_size bigint not null check(byte_size between 1 and 8388608),
 sha256 bytea not null check(octet_length(sha256)=32),
 created_by uuid not null references public.v26_admin_identities(id) on delete restrict,
 created_at timestamptz not null default now(),
 primary key(project_id,object_key),
 check((media_kind='image' and content_type='image/webp' and byte_size<=2097152) or
       (media_kind='audio' and content_type<>'image/webp' and byte_size<=8388608))
);
alter table public.v26_invitation_media enable row level security;
revoke all on public.v26_invitation_media from public,anon,authenticated,service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('v26-invitation-media','v26-invitation-media',false,8388608,array['image/webp','audio/mpeg','audio/wav','audio/ogg','audio/mp4']),
      ('v26-published-media','v26-published-media',true,8388608,array['image/webp','audio/mpeg','audio/wav','audio/ogg','audio/mp4'])
on conflict(id) do update set public=excluded.public,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists v26_invitation_media_deny_all on storage.objects;
create policy v26_invitation_media_deny_all on storage.objects as restrictive for all to anon,authenticated
using(false) with check(false);
alter table public.v26_invitation_drafts enable row level security;
revoke all on public.v26_invitation_drafts from public,anon,authenticated,service_role;

create function public.v26_admin_register_media(p_actor uuid,p_project uuid,p_object_key text,p_kind text,p_type text,p_size bigint,p_sha256 bytea)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.v26_admin_identities where id=p_actor and status='active')
   or p_project is null or p_object_key is null or p_object_key !~ ('^'||p_project::text||'/[0-9a-f-]{36}\.[a-z0-9]+$')
   or p_kind not in ('image','audio') or p_type not in ('image/webp','audio/mpeg','audio/wav','audio/ogg','audio/mp4')
   or p_sha256 is null or octet_length(p_sha256)<>32 then raise exception 'Invalid media' using errcode='22023'; end if;
 if p_size is null or p_size<1 or p_size>8388608 or (p_kind='image' and (p_type<>'image/webp' or p_size>2097152)) then raise exception 'Invalid media' using errcode='22023'; end if;
 if not exists(select 1 from public.v26_invitation_projects where id=p_project and status in ('draft','published')) then raise exception 'Unavailable' using errcode='P0002'; end if;
 insert into public.v26_invitation_media(project_id,object_key,media_kind,content_type,byte_size,sha256,created_by)
 values(p_project,p_object_key,p_kind,p_type,p_size,p_sha256,p_actor);
 return true;
end $$;
revoke all on function public.v26_admin_register_media(uuid,uuid,text,text,text,bigint,bytea) from public,anon,authenticated;
grant execute on function public.v26_admin_register_media(uuid,uuid,text,text,text,bigint,bytea) to service_role;

create function public.v26_admin_save_invitation(p_actor uuid,p_project uuid,p_content jsonb,p_expected_version bigint)
returns bigint language plpgsql security definer set search_path='' as $$
declare current_version bigint; project_row public.v26_invitation_projects%rowtype;
begin
 if not exists(select 1 from public.v26_admin_identities where id=p_actor and status='active') then raise exception 'Unavailable' using errcode='28000'; end if;
  if p_content is null or jsonb_typeof(p_content)<>'object' or octet_length(p_content::text)>12000000 or p_expected_version<0 then raise exception 'Invalid content' using errcode='22023'; end if;
 select * into project_row from public.v26_invitation_projects where id=p_project for update;
 if not found or project_row.status not in ('draft','published') then raise exception 'Unavailable' using errcode='P0002'; end if;
 select version into current_version from public.v26_invitation_drafts where project_id=p_project for update;
 if not found then
  if p_expected_version<>0 then raise exception 'Revision conflict' using errcode='40001'; end if;
  insert into public.v26_invitation_drafts(project_id,content,updated_by) values(p_project,p_content,p_actor) returning version into current_version;
 else
  if current_version<>p_expected_version then raise exception 'Revision conflict' using errcode='40001'; end if;
  update public.v26_invitation_drafts set content=p_content,version=version+1,updated_by=p_actor,updated_at=now() where project_id=p_project returning version into current_version;
 end if;
 insert into public.v26_audit_events(actor_admin_id,project_id,action,entity_type,entity_id,metadata)
 values(p_actor,p_project,'admin.invitation.save','invitation',p_project,jsonb_build_object('draft_version',current_version));
 return current_version;
end $$;

create function public.v26_admin_read_invitation(p_actor uuid,p_project uuid)
returns table(content jsonb,draft_version bigint,project_status text,active_revision_id uuid,active_revision integer)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.v26_admin_identities where id=p_actor and status='active') then raise exception 'Unavailable' using errcode='28000'; end if;
 return query select d.content,d.version,p.status,r.id,r.revision from public.v26_invitation_projects p
 left join public.v26_invitation_drafts d on d.project_id=p.id
 left join public.v26_published_revisions r on r.id=p.active_revision_id and r.project_id=p.id where p.id=p_project;
 if not found then raise exception 'Unavailable' using errcode='P0002'; end if;
end $$;

create function public.v26_admin_publish_invitation(p_actor uuid,p_project uuid,p_snapshot jsonb,p_hash bytea,p_unpublish boolean default false)
returns table(revision_id uuid,revision integer,project_status text)
language plpgsql security definer set search_path='' as $$
declare p public.v26_invitation_projects%rowtype; next_revision integer; rid uuid;
begin
 if not exists(select 1 from public.v26_admin_identities where id=p_actor and status='active') then raise exception 'Unavailable' using errcode='28000'; end if;
 select * into p from public.v26_invitation_projects where id=p_project for update;
 if not found or p.status not in ('draft','published') then raise exception 'Unavailable' using errcode='P0002'; end if;
 if p_unpublish then
  if p.active_revision_id is null then raise exception 'No active publication' using errcode='P0002'; end if;
  update public.v26_invitation_projects set status='draft',active_revision_id=null,updated_at=now() where id=p_project;
  insert into public.v26_audit_events(actor_admin_id,project_id,action,entity_type,entity_id,metadata) values(p_actor,p_project,'admin.invitation.unpublish','project',p_project,'{}'::jsonb);
  return query select null::uuid,null::integer,'draft'::text; return;
 end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot)<>'object' or octet_length(p_snapshot::text)>1000000 or p_hash is null or octet_length(p_hash)<>32 then raise exception 'Invalid snapshot' using errcode='22023'; end if;
 select coalesce(max(r.revision),0)+1 into next_revision from public.v26_published_revisions r where r.project_id=p_project;
 insert into public.v26_published_revisions(project_id,revision,content_snapshot,content_sha256,published_by) values(p_project,next_revision,p_snapshot,p_hash,p_actor) returning id into rid;
 update public.v26_invitation_projects set status='published',active_revision_id=rid,updated_at=now() where id=p_project;
 insert into public.v26_audit_events(actor_admin_id,project_id,action,entity_type,entity_id,metadata) values(p_actor,p_project,case when p.active_revision_id is null then 'admin.invitation.publish' else 'admin.invitation.republish' end,'revision',rid,jsonb_build_object('revision',next_revision));
 return query select rid,next_revision,'published'::text;
end $$;

revoke all on function public.v26_admin_save_invitation(uuid,uuid,jsonb,bigint),public.v26_admin_read_invitation(uuid,uuid),public.v26_admin_publish_invitation(uuid,uuid,jsonb,bytea,boolean) from public,anon,authenticated;
grant execute on function public.v26_admin_save_invitation(uuid,uuid,jsonb,bigint),public.v26_admin_read_invitation(uuid,uuid),public.v26_admin_publish_invitation(uuid,uuid,jsonb,bytea,boolean) to service_role;

-- Public bearer resolution returns only the active immutable snapshot and this guest's name.
create function public.v26_public_resolve_guest(p_digest bytea)
returns table(display_name text,content_snapshot jsonb,revision integer)
language plpgsql security definer set search_path='' as $$
begin
 if p_digest is null or octet_length(p_digest)<>32 then return; end if;
 return query
 select guest.display_name,revision.content_snapshot,revision.revision
 from public.v26_guest_tokens token
 join public.v26_registered_guests guest on guest.id=token.guest_id and guest.project_id=token.project_id
 join public.v26_invitation_projects project on project.id=token.project_id
 join public.v26_published_revisions revision on revision.id=project.active_revision_id and revision.project_id=project.id
 where token.lookup_hmac_sha256=p_digest and token.revoked_at is null
   and (token.expires_at is null or token.expires_at>now())
   and guest.status='active' and project.status='published'
   and (project.expires_at is null or project.expires_at>now());
end $$;
revoke all on function public.v26_public_resolve_guest(bytea) from public,anon,authenticated;
grant execute on function public.v26_public_resolve_guest(bytea) to service_role;

create function public.v26_admin_resend_client_identity(p_actor uuid,p_auth_user uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.v26_admin_identities where id=p_actor and status='active') then raise exception 'Unavailable' using errcode='28000'; end if;
 return exists(
   select 1 from public.v26_client_memberships membership
   join public.v26_client_accounts account on account.id=membership.account_id
   where membership.auth_user_id=p_auth_user and membership.status='active' and account.status='active'
 );
end $$;
revoke all on function public.v26_admin_resend_client_identity(uuid,uuid) from public,anon,authenticated;
grant execute on function public.v26_admin_resend_client_identity(uuid,uuid) to service_role;

commit;