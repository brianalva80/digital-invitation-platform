-- V26.5.1B identity lookup. Migration 202612010001 was already applied
-- manually in staging; this is additive and must be reviewed before owner-run.
begin;

create function public.v26_resolve_identity(p_auth_user_id uuid)
returns table (
  identity_kind text,
  admin_identity_id uuid,
  account_id uuid,
  membership_id uuid,
  project_id uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_id uuid := p_auth_user_id;
begin
  if actor_id is null then
    raise exception 'Identity unavailable' using errcode = '28000';
  end if;
  if not exists (select 1 from auth.users u where u.id = actor_id and u.deleted_at is null) then
    raise exception 'Identity unavailable' using errcode = '28000';
  end if;

  if exists (select 1 from public.v26_admin_identities a where a.auth_user_id = actor_id)
     and exists (select 1 from public.v26_client_memberships m where m.auth_user_id = actor_id) then
    raise exception 'Identity unavailable' using errcode = '28000';
  end if;

  return query
  select 'admin'::text, a.id, null::uuid, null::uuid, null::uuid
    from public.v26_admin_identities a
   where a.auth_user_id = actor_id and a.status = 'active';

  if found then return; end if;

  return query
  select 'client'::text, null::uuid, m.account_id, m.id, p.id
    from public.v26_client_memberships m
    join public.v26_client_accounts c on c.id = m.account_id and c.status = 'active'
    join public.v26_invitation_projects p on p.account_id = c.id
   where m.auth_user_id = actor_id
     and m.status = 'active'
     and p.status in ('draft', 'published');

  if (select count(*) from public.v26_client_memberships m
      join public.v26_client_accounts c on c.id = m.account_id and c.status = 'active'
      join public.v26_invitation_projects p on p.account_id = c.id
      where m.auth_user_id = actor_id and m.status = 'active' and p.status in ('draft', 'published')) <> 1 then
    raise exception 'Identity unavailable' using errcode = '28000';
  end if;

  if not found then
    raise exception 'Identity unavailable' using errcode = '28000';
  end if;
end;
$$;

revoke all on function public.v26_resolve_identity(uuid) from public, anon, authenticated, service_role;
grant execute on function public.v26_resolve_identity(uuid) to service_role;

commit;