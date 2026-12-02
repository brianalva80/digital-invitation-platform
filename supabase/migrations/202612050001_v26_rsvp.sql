-- V26 RSVP MVP. Additive and owner-reviewed/manual staging execution only.
begin;

create table public.v26_guest_rsvps (
  guest_id uuid primary key,
  project_id uuid not null,
  attendance text not null check(attendance in ('attending','not_attending')),
  message text not null default '' check(length(message)<=300),
  submitted_at timestamptz not null default now(),
  foreign key(guest_id,project_id) references public.v26_registered_guests(id,project_id) on delete restrict
);
create index v26_guest_rsvps_project_attendance_idx on public.v26_guest_rsvps(project_id,attendance);
alter table public.v26_guest_rsvps enable row level security;
revoke all on public.v26_guest_rsvps from public,anon,authenticated,service_role;

create function public.v26_public_submit_rsvp(p_digest bytea,p_attendance text,p_message text)
returns table(attendance text,submitted_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare guest uuid; project uuid; state text; stamp timestamptz;
begin
  if p_digest is null or octet_length(p_digest)<>32
    or p_attendance not in ('attending','not_attending')
    or p_message is null or length(p_message)>300 then
    raise exception 'Invalid RSVP' using errcode='22023';
  end if;
  select g.id,g.project_id into guest,project
  from public.v26_guest_tokens t
  join public.v26_registered_guests g on g.id=t.guest_id and g.project_id=t.project_id
  join public.v26_invitation_projects p on p.id=t.project_id
  join public.v26_published_revisions r on r.id=p.active_revision_id and r.project_id=p.id
  join public.v26_client_accounts a on a.id=p.account_id and a.status='active'
  where t.lookup_hmac_sha256=p_digest and t.revoked_at is null
    and (t.expires_at is null or t.expires_at>now())
    and g.status='active' and p.status='published'
    and (p.expires_at is null or p.expires_at>now())
  for update of t,g,p;
  if guest is null then raise exception 'Unavailable' using errcode='P0002'; end if;
  insert into public.v26_guest_rsvps(guest_id,project_id,attendance,message)
  values(guest,project,p_attendance,p_message)
  on conflict(guest_id) do update set attendance=excluded.attendance,message=excluded.message,submitted_at=now()
  returning v26_guest_rsvps.attendance,v26_guest_rsvps.submitted_at into state,stamp;
  return query select state,stamp;
end $$;

create function public.v26_client_rsvp_summary(p_actor uuid)
returns table(attending integer,not_attending integer,no_response integer)
language plpgsql stable security definer set search_path='' as $$
declare scoped_project uuid;
begin
  if p_actor is null or not exists(
    select 1 from public.v26_client_memberships m
    join public.v26_client_accounts a on a.id=m.account_id
    join public.v26_invitation_projects p on p.account_id=a.id
    where m.id=p_actor and m.status='active' and a.status='active'
      and p.status in ('draft','published') and (p.expires_at is null or p.expires_at>now())
  ) then raise exception 'Unavailable' using errcode='28000'; end if;
  select p.id into scoped_project
  from public.v26_client_memberships m
  join public.v26_client_accounts a on a.id=m.account_id
  join public.v26_invitation_projects p on p.account_id=a.id
  where m.id=p_actor and m.status='active' and a.status='active'
    and p.status in ('draft','published') and (p.expires_at is null or p.expires_at>now());
  if scoped_project is null then raise exception 'Unavailable' using errcode='28000'; end if;
  return query
  select count(*) filter(where r.attendance='attending')::integer,
         count(*) filter(where r.attendance='not_attending')::integer,
         count(*) filter(where g.status='active' and r.guest_id is null)::integer
  from public.v26_client_memberships m
  join public.v26_client_accounts a on a.id=m.account_id
  join public.v26_invitation_projects p on p.account_id=a.id
  left join public.v26_registered_guests g on g.project_id=p.id and g.status='active'
  left join public.v26_guest_rsvps r on r.guest_id=g.id and r.project_id=p.id
  where p.id=scoped_project;
end $$;

revoke all on function public.v26_public_submit_rsvp(bytea,text,text),public.v26_client_rsvp_summary(uuid) from public,anon,authenticated;
grant execute on function public.v26_public_submit_rsvp(bytea,text,text),public.v26_client_rsvp_summary(uuid) to service_role;
commit;