-- AMPLOP V26 Batch 1B admin operations. Additive; owner review and manual staging execution only.
begin;

alter table public.v26_invitation_projects add column template_key text not null default 'secret-letter'
 check(template_key in ('secret-letter','cinematic-romance','wedding-editorial','enchanted-garden','our-story'));
create unique index v26_admin_create_request_idx on public.v26_audit_events(request_id) where action='admin.project.create';

create function public.v26_client_project_summary(p_actor uuid)
returns table(project_id uuid,project_status text,granted_slots integer,issued_slots integer,remaining_slots integer,active_guests integer,sent_guests integer,unsent_guests integer)
language plpgsql stable security definer set search_path='' as $$
begin
 if p_actor is null or not exists(
  select 1 from public.v26_client_memberships m join public.v26_client_accounts a on a.id=m.account_id
  join public.v26_invitation_projects p on p.account_id=a.id
  where m.id=p_actor and m.status='active' and a.status='active' and p.status in ('draft','published')
    and (p.expires_at is null or p.expires_at>now())
 ) then raise exception 'Unavailable' using errcode='28000'; end if;
 return query select p.id,p.status,q.granted_slots,q.issued_slots,q.granted_slots-q.issued_slots,
  count(g.id) filter(where g.status='active')::integer,
  count(g.id) filter(where g.status='active' and d.status='sent')::integer,
  count(g.id) filter(where g.status='active' and coalesce(d.status,'unsent')='unsent')::integer
 from public.v26_client_memberships m join public.v26_client_accounts a on a.id=m.account_id
 join public.v26_invitation_projects p on p.account_id=a.id join public.v26_invitation_quotas q on q.project_id=p.id
 left join public.v26_registered_guests g on g.project_id=p.id
 left join public.v26_guest_distribution_status d on d.guest_id=g.id and d.project_id=p.id
 where m.id=p_actor group by p.id,p.status,q.granted_slots,q.issued_slots;
end $$;

create function public.v26_admin_list_accounts(p_actor uuid)
returns table(account_id uuid,account_status text,project_id uuid,project_status text,order_reference text,site_key text,template_key text,granted_slots integer,issued_slots integer,client_count integer,created_at timestamptz,client_auth_user_id uuid)
language plpgsql stable security definer set search_path='' as $$
begin
 if p_actor is null or not exists(select 1 from public.v26_admin_identities where id=p_actor and status='active') then raise exception 'Unavailable' using errcode='28000'; end if;
 return query select a.id,a.status,p.id,p.status,p.order_reference,p.site_key,
  p.template_key,q.granted_slots,q.issued_slots,
   count(m.id)::integer,a.created_at,(array_agg(m.auth_user_id order by m.created_at))[1]
 from public.v26_client_accounts a join public.v26_invitation_projects p on p.account_id=a.id
 join public.v26_invitation_quotas q on q.project_id=p.id left join public.v26_client_memberships m on m.account_id=a.id and m.status<>'closed'
 group by a.id,p.id,q.granted_slots,q.issued_slots order by a.created_at desc;
end $$;

create function public.v26_admin_create_project(p_actor uuid,p_auth_user uuid,p_order_reference text,p_site_key text,p_template_key text,p_initial_quota integer,p_request uuid)
returns table(account_id uuid,project_id uuid,membership_id uuid)
language plpgsql security definer set search_path='' as $$
declare aid uuid; pid uuid; mid uuid; revision_id uuid;
begin
 if p_actor is null or not exists(select 1 from public.v26_admin_identities where id=p_actor and status='active') then raise exception 'Unavailable' using errcode='28000'; end if;
 if p_auth_user is null or p_request is null or p_order_reference is null or length(btrim(p_order_reference)) not between 1 and 120
  or p_site_key !~ '^[a-z0-9][a-z0-9-]{0,62}$' or p_template_key not in ('secret-letter','cinematic-romance','wedding-editorial','enchanted-garden','our-story')
  or p_initial_quota not between 0 and 1000000 then raise exception 'Invalid input' using errcode='22023'; end if;
 select project_id into pid from public.v26_audit_events where request_id=p_request and action='admin.project.create';
 if pid is not null then select p.account_id,m.id into aid,mid from public.v26_invitation_projects p join public.v26_client_memberships m on m.account_id=p.account_id where p.id=pid and m.auth_user_id=p_auth_user; return query select aid,pid,mid; return; end if;
 if exists(select 1 from public.v26_client_memberships where auth_user_id=p_auth_user) then raise exception 'Unavailable' using errcode='23505'; end if;
 insert into public.v26_client_accounts default values returning id into aid;
 insert into public.v26_invitation_projects(account_id,order_reference,site_key,template_key) values(aid,btrim(p_order_reference),p_site_key,p_template_key) returning id into pid;
 insert into public.v26_invitation_quotas(project_id,granted_slots) values(pid,p_initial_quota);
 insert into public.v26_client_memberships(account_id,auth_user_id) values(aid,p_auth_user) returning id into mid;
 insert into public.v26_audit_events(actor_admin_id,project_id,action,entity_type,entity_id,request_id,metadata)
 values(p_actor,pid,'admin.project.create','project',pid,p_request,jsonb_build_object('account_id',aid,'template_key',p_template_key,'initial_quota',p_initial_quota));
 return query select aid,pid,mid;
end $$;

create function public.v26_admin_set_status(p_actor uuid,p_account uuid,p_status text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare old_status text; pid uuid;
begin
 if not exists(select 1 from public.v26_admin_identities where id=p_actor and status='active') then raise exception 'Unavailable' using errcode='28000'; end if;
 if p_status not in ('active','suspended','closed') then raise exception 'Invalid input' using errcode='22023'; end if;
 select status into old_status from public.v26_client_accounts where id=p_account for update;
 if not found then raise exception 'Unavailable' using errcode='P0002'; end if;
 update public.v26_client_accounts set status=p_status,updated_at=now() where id=p_account;
 update public.v26_client_memberships set status=case when p_status='active' then 'active' else p_status end where account_id=p_account and status<>'closed';
 select id into pid from public.v26_invitation_projects where account_id=p_account;
 if p_status='suspended' then update public.v26_invitation_projects set status='suspended',updated_at=now() where id=pid and status in ('draft','published');
 elsif p_status='active' then update public.v26_invitation_projects set status=case when active_revision_id is null then 'draft' else 'published' end,updated_at=now() where id=pid and status='suspended'; end if;
 insert into public.v26_audit_events(actor_admin_id,project_id,action,entity_type,entity_id,request_id,metadata) values(p_actor,pid,'admin.account.status','account',p_account,p_request,jsonb_build_object('before',old_status,'after',p_status));
 return true;
end $$;

create function public.v26_admin_adjust_quota(p_actor uuid,p_project uuid,p_delta integer,p_reason text,p_request uuid)
returns table(granted_slots integer,issued_slots integer)
language plpgsql security definer set search_path='' as $$
declare q public.v26_invitation_quotas%rowtype; aid uuid;
begin
 if not exists(select 1 from public.v26_admin_identities where id=p_actor and status='active') then raise exception 'Unavailable' using errcode='28000'; end if;
 if p_delta is null or p_delta=0 or abs(p_delta)>1000000 or length(btrim(coalesce(p_reason,''))) not between 1 and 1000 then raise exception 'Invalid input' using errcode='22023'; end if;
 select account_id into aid from public.v26_invitation_projects where id=p_project;
 if aid is null then raise exception 'Unavailable' using errcode='P0002'; end if;
 select * into q from public.v26_invitation_quotas where project_id=p_project for update;
 if q.granted_slots+p_delta<q.issued_slots or q.granted_slots+p_delta not between 0 and 1000000 then raise exception 'Invalid quota adjustment' using errcode='23514'; end if;
 update public.v26_invitation_quotas set granted_slots=q.granted_slots+p_delta,version=version+1,updated_at=now() where project_id=p_project returning * into q;
 if p_delta>0 then insert into public.v26_admin_quota_adjustments(project_id,admin_identity_id,delta,previous_grant,new_grant,reason) values(p_project,p_actor,p_delta,q.granted_slots-p_delta,q.granted_slots,btrim(p_reason)); end if;
 insert into public.v26_audit_events(actor_admin_id,project_id,action,entity_type,entity_id,request_id,metadata) values(p_actor,p_project,'admin.quota.adjust','quota',p_project,p_request,jsonb_build_object('delta',p_delta,'before',q.granted_slots-p_delta,'after',q.granted_slots,'reason',btrim(p_reason)));
 return query select q.granted_slots,q.issued_slots;
end $$;

create function public.v26_admin_audit_list(p_actor uuid,p_limit integer default 100)
returns table(id uuid,project_id uuid,action text,entity_type text,entity_id uuid,created_at timestamptz) language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.v26_admin_identities where id=p_actor and status='active') then raise exception 'Unavailable' using errcode='28000'; end if;
 return query select e.id,e.project_id,e.action,e.entity_type,e.entity_id,e.created_at from public.v26_audit_events e where e.actor_admin_id is not null order by e.created_at desc limit greatest(1,least(coalesce(p_limit,100),500));
end $$;

revoke all on function public.v26_client_project_summary(uuid),public.v26_admin_list_accounts(uuid),public.v26_admin_create_project(uuid,uuid,text,text,text,integer,uuid),public.v26_admin_set_status(uuid,uuid,text,uuid),public.v26_admin_adjust_quota(uuid,uuid,integer,text,uuid),public.v26_admin_audit_list(uuid,integer) from public,anon,authenticated;
grant execute on function public.v26_client_project_summary(uuid),public.v26_admin_list_accounts(uuid),public.v26_admin_create_project(uuid,uuid,text,text,text,integer,uuid),public.v26_admin_set_status(uuid,uuid,text,uuid),public.v26_admin_adjust_quota(uuid,uuid,integer,text,uuid),public.v26_admin_audit_list(uuid,integer) to service_role;
commit;