-- Publicly display only approved, active Area Connect verification badges.
-- Owner-only review functions keep payment approval and badge issuance atomic.

create table if not exists public.verified_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  verification_type text not null check (verification_type in ('individual','business','professional')),
  badge_label text not null default 'Area Connect Verified',
  approved_at timestamptz not null default now(),
  active boolean not null default true
);
alter table public.verified_members enable row level security;
grant select on public.verified_members to anon, authenticated;
grant insert, update, delete on public.verified_members to authenticated;
create policy "public can view active verification badges"
  on public.verified_members for select to anon, authenticated using (active = true);
create policy "owner manages verification badges"
  on public.verified_members for all to authenticated
  using (public.is_platform_owner()) with check (public.is_platform_owner());

create or replace function public.review_area_connect_payment(p_payment_id uuid,p_decision text,p_admin_note text default '')
returns void language plpgsql security invoker set search_path = public
as $$
declare
  payment_row public.payment_records%rowtype;
  subscription_row public.subscriptions%rowtype;
  start_time timestamptz := now();
begin
  if not public.is_platform_owner() then raise exception 'Only the platform owner can review payments'; end if;
  if p_decision not in ('confirmed','rejected') then raise exception 'Invalid payment decision'; end if;
  select * into payment_row from public.payment_records where id=p_payment_id for update;
  if not found then raise exception 'Payment record not found'; end if;
  if payment_row.status <> 'pending_review' then raise exception 'This payment has already been reviewed'; end if;
  select * into subscription_row from public.subscriptions where id=payment_row.subscription_id for update;
  if not found then raise exception 'Subscription not found'; end if;
  update public.payment_records set status=p_decision,admin_note=coalesce(p_admin_note,''),reviewed_at=now(),reviewed_by=auth.uid()
    where id=p_payment_id;
  if p_decision='confirmed' then
    update public.subscriptions set status='active',starts_at=start_time,
      ends_at=case when billing_period='annual' then start_time+interval '1 year' else start_time+interval '1 month' end,
      updated_at=now(),reviewed_by=auth.uid() where id=payment_row.subscription_id;
  else
    update public.subscriptions set status='rejected',updated_at=now(),reviewed_by=auth.uid()
      where id=payment_row.subscription_id;
  end if;
  insert into public.platform_admin_audit(actor_user_id,action,target_type,target_id,details)
  values(auth.uid(),'payment_'||p_decision,'payment_record',p_payment_id::text,
    jsonb_build_object('subscription_id',payment_row.subscription_id,'amount_ngn',payment_row.amount_ngn));
end;
$$;
grant execute on function public.review_area_connect_payment(uuid,text,text) to authenticated;

create or replace function public.review_area_connect_verification(p_application_id uuid,p_decision text,p_review_note text default '')
returns void language plpgsql security invoker set search_path = public
as $$
declare application_row public.verification_applications%rowtype;
begin
  if not public.is_platform_owner() then raise exception 'Only the platform owner can review verification applications'; end if;
  if p_decision not in ('approved','rejected','needs_information') then raise exception 'Invalid verification decision'; end if;
  select * into application_row from public.verification_applications where id=p_application_id for update;
  if not found then raise exception 'Verification application not found'; end if;
  if application_row.status not in ('pending','under_review','needs_information') then raise exception 'This application is not awaiting review'; end if;
  update public.verification_applications set status=p_decision,decision_note=coalesce(p_review_note,''),reviewed_at=now(),reviewed_by=auth.uid()
    where id=p_application_id;
  insert into public.verification_reviews(application_id,reviewer_user_id,decision,review_note)
    values(p_application_id,auth.uid(),p_decision,coalesce(p_review_note,''));
  if p_decision='approved' then
    insert into public.verified_members(user_id,verification_type,badge_label,approved_at,active)
      values(application_row.user_id,application_row.verification_type,'Area Connect Verified',now(),true)
    on conflict(user_id) do update set verification_type=excluded.verification_type,badge_label=excluded.badge_label,
      approved_at=excluded.approved_at,active=true;
  end if;
  insert into public.platform_admin_audit(actor_user_id,action,target_type,target_id,details)
    values(auth.uid(),'verification_'||p_decision,'verification_application',p_application_id::text,
      jsonb_build_object('user_id',application_row.user_id,'verification_type',application_row.verification_type));
end;
$$;
grant execute on function public.review_area_connect_verification(uuid,text,text) to authenticated;
