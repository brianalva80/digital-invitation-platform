-- V26.5.1A additive schema foundation. Review/apply only in separately
-- authorized isolated staging. No RPCs or browser access policies are included.
begin;

create table public.v26_admin_identities (
 id uuid primary key default gen_random_uuid(), auth_user_id uuid not null unique,
 status text not null default 'active' check(status in ('active','suspended','closed')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.v26_client_accounts (
 id uuid primary key default gen_random_uuid(), status text not null default 'active' check(status in ('active','suspended','closed')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.v26_client_memberships (
 id uuid primary key default gen_random_uuid(), account_id uuid not null references public.v26_client_accounts(id) on delete restrict,
 auth_user_id uuid not null unique, role text not null default 'client' check(role='client'),
 status text not null default 'active' check(status in ('active','suspended','closed')),
 created_at timestamptz not null default now(), unique(account_id,auth_user_id), unique(id,account_id)
);
create index v26_client_memberships_account_idx on public.v26_client_memberships(account_id);
create table public.v26_invitation_projects (
 id uuid primary key default gen_random_uuid(), account_id uuid not null unique references public.v26_client_accounts(id) on delete restrict,
 order_reference text not null unique check(length(order_reference) between 1 and 120),
 site_key text not null unique check(site_key ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
 status text not null default 'draft' check(status in ('draft','published','suspended','expired','closed')),
 active_revision_id uuid, expires_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(id,account_id), check(expires_at is null or expires_at>created_at)
);
create index v26_invitation_projects_status_expiry_idx on public.v26_invitation_projects(status,expires_at);
create table public.v26_published_revisions (
 id uuid primary key default gen_random_uuid(), project_id uuid not null references public.v26_invitation_projects(id) on delete restrict,
 revision integer not null check(revision between 1 and 2147483647),
 content_snapshot jsonb not null check(jsonb_typeof(content_snapshot)='object' and octet_length(content_snapshot::text)<=2000000),
 content_sha256 bytea not null check(octet_length(content_sha256)=32),
 published_by uuid not null references public.v26_admin_identities(id) on delete restrict,
 published_at timestamptz not null default now(), unique(project_id,revision), unique(id,project_id)
);
create index v26_published_revisions_project_time_idx on public.v26_published_revisions(project_id,published_at desc);
alter table public.v26_invitation_projects add constraint v26_project_active_revision_fk
 foreign key(active_revision_id,id) references public.v26_published_revisions(id,project_id) on delete restrict;

create table public.v26_invitation_quotas (
 project_id uuid primary key references public.v26_invitation_projects(id) on delete restrict,
 granted_slots integer not null check(granted_slots between 0 and 1000000),
 issued_slots integer not null default 0 check(issued_slots between 0 and 1000000),
 version bigint not null default 1 check(version>0), updated_at timestamptz not null default now(),
 check(granted_slots>=issued_slots)
);
create table public.v26_registered_guests (
 id uuid primary key default gen_random_uuid(), project_id uuid not null references public.v26_invitation_projects(id) on delete restrict,
 display_name text not null check(length(btrim(display_name)) between 1 and 160),
 normalized_name text not null check(length(normalized_name) between 1 and 200),
 whatsapp_number text check(whatsapp_number is null or whatsapp_number ~ '^\+[1-9][0-9]{1,14}$'),
 status text not null default 'active' check(status in ('active','revoked','deleted')),
 slot_issued_at timestamptz not null default now(), created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(), row_version bigint not null default 1 check(row_version>0), unique(id,project_id)
);
create index v26_registered_guests_project_created_idx on public.v26_registered_guests(project_id,created_at,id);
create index v26_registered_guests_project_name_idx on public.v26_registered_guests(project_id,normalized_name);
create table public.v26_guest_tokens (
 id uuid primary key default gen_random_uuid(), guest_id uuid not null unique, project_id uuid not null,
 lookup_hmac_sha256 bytea not null unique check(octet_length(lookup_hmac_sha256)=32),
 token_ciphertext bytea not null check(octet_length(token_ciphertext) between 28 and 512),
 encryption_key_version smallint not null check(encryption_key_version between 1 and 32767),
 encryption_nonce bytea not null check(octet_length(encryption_nonce) between 12 and 32),
 created_at timestamptz not null default now(), revoked_at timestamptz,
 revoked_by uuid references public.v26_admin_identities(id) on delete restrict, expires_at timestamptz, last_retrieved_at timestamptz,
 foreign key(guest_id,project_id) references public.v26_registered_guests(id,project_id) on delete restrict,
 check((revoked_at is null)=(revoked_by is null)), check(expires_at is null or expires_at>created_at)
);
create index v26_guest_tokens_project_active_idx on public.v26_guest_tokens(project_id,expires_at) where revoked_at is null;
create table public.v26_guest_distribution_status (
 guest_id uuid primary key, project_id uuid not null, account_id uuid not null,
 status text not null default 'unsent' check(status in ('unsent','sent')),
 sent_at timestamptz, sent_by uuid,
 updated_at timestamptz not null default now(),
 foreign key(guest_id,project_id) references public.v26_registered_guests(id,project_id) on delete restrict,
 foreign key(project_id,account_id) references public.v26_invitation_projects(id,account_id) on delete restrict,
 foreign key(sent_by,account_id) references public.v26_client_memberships(id,account_id) on delete restrict,
 check((status='unsent' and sent_at is null and sent_by is null) or (status='sent' and sent_at is not null and sent_by is not null))
);
create index v26_guest_distribution_project_status_idx on public.v26_guest_distribution_status(project_id,status);
create table public.v26_admin_quota_adjustments (
 id uuid primary key default gen_random_uuid(), project_id uuid not null references public.v26_invitation_projects(id) on delete restrict,
 admin_identity_id uuid not null references public.v26_admin_identities(id) on delete restrict,
 delta integer not null check(delta between 1 and 1000000), previous_grant integer not null check(previous_grant between 0 and 1000000),
 new_grant integer not null check(new_grant between 1 and 1000000), reason text not null check(length(btrim(reason)) between 1 and 1000),
 created_at timestamptz not null default now(), check(new_grant=previous_grant+delta)
);
create index v26_quota_adjustments_project_time_idx on public.v26_admin_quota_adjustments(project_id,created_at desc);
create table public.v26_audit_events (
 id uuid primary key default gen_random_uuid(), actor_admin_id uuid references public.v26_admin_identities(id) on delete restrict,
 actor_membership_id uuid references public.v26_client_memberships(id) on delete restrict,
 project_id uuid references public.v26_invitation_projects(id) on delete restrict,
 action text not null check(length(action) between 1 and 100), entity_type text not null check(length(entity_type) between 1 and 80),
 entity_id uuid, request_id uuid,
 metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(metadata)='object' and octet_length(metadata::text)<=16000),
 created_at timestamptz not null default now(), check(num_nonnulls(actor_admin_id,actor_membership_id)=1)
);
create index v26_audit_events_project_time_idx on public.v26_audit_events(project_id,created_at desc);
create index v26_audit_events_actor_time_idx on public.v26_audit_events(actor_admin_id,actor_membership_id,created_at desc);

create function public.v26_enforce_membership_cap() returns trigger language plpgsql set search_path='' as $$
declare account_to_lock uuid; old_account_id uuid;
begin
 -- Lock both accounts in stable order for moves, serializing concurrent inserts,
 -- reactivations, and account changes without introducing lock-order deadlocks.
 old_account_id:=new.account_id;
 if tg_op='UPDATE' then old_account_id:=old.account_id; end if;
 for account_to_lock in
  select distinct x from unnest(array[new.account_id,old_account_id]) as ids(x) order by x
 loop
  perform 1 from public.v26_client_accounts where id=account_to_lock for update;
 end loop;
 if new.status<>'closed' and (
  select count(*) from public.v26_client_memberships m
  where m.account_id=new.account_id and m.status<>'closed'
   and (tg_op<>'UPDATE' or m.id<>new.id)
 )>=2 then
  raise exception 'Client account membership limit reached' using errcode='23514'; end if;
 return new;
end; $$;
create trigger v26_membership_cap_before_insert_or_update before insert or update of account_id,status
 on public.v26_client_memberships for each row execute function public.v26_enforce_membership_cap();
create function public.v26_keep_issued_slots_monotonic() returns trigger language plpgsql set search_path='' as $$
begin
 if new.issued_slots<old.issued_slots then raise exception 'Issued slots cannot decrease' using errcode='23514'; end if;
 return new;
end; $$;
create trigger v26_quota_issued_monotonic before update of issued_slots on public.v26_invitation_quotas for each row execute function public.v26_keep_issued_slots_monotonic();

alter table public.v26_admin_identities enable row level security;
alter table public.v26_client_accounts enable row level security;
alter table public.v26_client_memberships enable row level security;
alter table public.v26_invitation_projects enable row level security;
alter table public.v26_published_revisions enable row level security;
alter table public.v26_invitation_quotas enable row level security;
alter table public.v26_registered_guests enable row level security;
alter table public.v26_guest_tokens enable row level security;
alter table public.v26_guest_distribution_status enable row level security;
alter table public.v26_admin_quota_adjustments enable row level security;
alter table public.v26_audit_events enable row level security;
revoke all on public.v26_admin_identities,public.v26_client_accounts,public.v26_client_memberships,
 public.v26_invitation_projects,public.v26_published_revisions,public.v26_invitation_quotas,
 public.v26_registered_guests,public.v26_guest_tokens,public.v26_guest_distribution_status,
 public.v26_admin_quota_adjustments,public.v26_audit_events from public,anon,authenticated,service_role;
revoke all on function public.v26_enforce_membership_cap(),public.v26_keep_issued_slots_monotonic() from public,anon,authenticated,service_role;
commit;