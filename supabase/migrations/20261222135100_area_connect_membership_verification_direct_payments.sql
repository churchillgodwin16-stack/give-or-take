-- Area Connect membership, direct bank-transfer payments, premium campaigns and independent verification.
-- Live payment collection remains disabled until the owner configures and tests the business account.

create extension if not exists pgcrypto;

create table if not exists public.platform_owner_allowlist (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  created_at timestamptz not null default now()
);
alter table public.platform_owner_allowlist enable row level security;
grant select on public.platform_owner_allowlist to authenticated;
create policy "owner can read own allowlist entry"
  on public.platform_owner_allowlist for select to authenticated
  using (lower(email) = lower((select auth.jwt() ->> 'email'))
    and coalesce((select auth.jwt() ->> 'email_verified'), 'false') = 'true');

insert into public.platform_owner_allowlist(email)
values ('churchillgodwin16@gmail.com')
on conflict (email) do nothing;

create or replace function public.is_platform_owner()
returns boolean language sql stable security invoker set search_path = public
as $$
  select exists (
    select 1 from public.platform_owner_allowlist o
    where lower(o.email) = lower((select auth.jwt() ->> 'email'))
      and coalesce((select auth.jwt() ->> 'email_verified'), 'false') = 'true'
  );
$$;

create table if not exists public.membership_plans (
  plan_code text primary key,
  display_name text not null,
  description text not null default '',
  monthly_price_ngn integer not null default 0 check (monthly_price_ngn >= 0),
  annual_price_ngn integer not null default 0 check (annual_price_ngn >= 0),
  promotions_per_month integer not null default 0 check (promotions_per_month >= 0),
  is_public boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.membership_plans enable row level security;
grant select on public.membership_plans to anon, authenticated;
grant insert, update, delete on public.membership_plans to authenticated;
create policy "public can view active public membership plans"
  on public.membership_plans for select to anon, authenticated using (is_public and is_active);
create policy "owner manages membership plans"
  on public.membership_plans for all to authenticated
  using (public.is_platform_owner()) with check (public.is_platform_owner());
insert into public.membership_plans(plan_code,display_name,description,monthly_price_ngn,annual_price_ngn,promotions_per_month)
values
 ('free','Free','Community access, normal posts, GIVE and TAKE.',0,0,0),
 ('premium','Premium','Automatic professional visibility with eight promotional posts each month.',2500,25000,8)
on conflict (plan_code) do update set
 display_name=excluded.display_name, description=excluded.description,
 monthly_price_ngn=excluded.monthly_price_ngn, annual_price_ngn=excluded.annual_price_ngn,
 promotions_per_month=excluded.promotions_per_month, updated_at=now();

create table if not exists public.platform_payment_settings (
 singleton boolean primary key default true check (singleton),
 provider_name text check (provider_name is null or provider_name in ('OPay','MoneyPoint')),
 bank_name text, account_name text, account_number text,
 payment_instructions text not null default 'Payment details will be published here when the Area Connect business account is ready.',
 payment_collection_enabled boolean not null default false,
 updated_at timestamptz not null default now()
);
alter table public.platform_payment_settings enable row level security;
grant select on public.platform_payment_settings to anon, authenticated;
grant update on public.platform_payment_settings to authenticated;
create policy "members can view payment details only when collection is enabled"
 on public.platform_payment_settings for select to anon, authenticated using (payment_collection_enabled=true);
create policy "owner can view payment settings"
 on public.platform_payment_settings for select to authenticated using (public.is_platform_owner());
create policy "owner manages payment settings"
 on public.platform_payment_settings for update to authenticated
 using (public.is_platform_owner()) with check (public.is_platform_owner());
insert into public.platform_payment_settings(singleton) values(true) on conflict(singleton) do nothing;

create table if not exists public.subscriptions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 plan_code text not null references public.membership_plans(plan_code),
 billing_period text not null check (billing_period in ('monthly','annual')),
 amount_ngn integer not null check (amount_ngn>=0),
 status text not null default 'pending_payment' check (status in ('pending_payment','active','expired','cancelled','rejected')),
 starts_at timestamptz, ends_at timestamptz,
 renewal_opt_in boolean not null default false,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id),
 check (ends_at is null or starts_at is null or ends_at>starts_at)
);
create index if not exists subscriptions_user_created_idx on public.subscriptions(user_id,created_at desc);
create index if not exists subscriptions_status_end_idx on public.subscriptions(status,ends_at);
alter table public.subscriptions enable row level security;
grant select,insert,update on public.subscriptions to authenticated;
create policy "members can view their subscriptions"
 on public.subscriptions for select to authenticated using (user_id=(select auth.uid()) or public.is_platform_owner());
create policy "members can request their own premium subscription"
 on public.subscriptions for insert to authenticated
 with check (user_id=(select auth.uid()) and status='pending_payment' and plan_code='premium' and renewal_opt_in=false);
create policy "owner manages subscriptions"
 on public.subscriptions for update to authenticated using (public.is_platform_owner()) with check (public.is_platform_owner());

create table if not exists public.payment_records (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 subscription_id uuid not null references public.subscriptions(id) on delete cascade,
 amount_ngn integer not null check (amount_ngn>0),
 sender_name text not null, transfer_reference text, proof_storage_path text,
 status text not null default 'pending_review' check (status in ('pending_review','confirmed','rejected')),
 member_note text not null default '', admin_note text not null default '',
 submitted_at timestamptz not null default now(), reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id)
);
create index if not exists payment_records_user_submitted_idx on public.payment_records(user_id,submitted_at desc);
create unique index if not exists payment_records_transfer_reference_uidx
 on public.payment_records(transfer_reference) where transfer_reference is not null and transfer_reference<>'';
alter table public.payment_records enable row level security;
grant select,insert,update on public.payment_records to authenticated;
create policy "members can view their own payment records"
 on public.payment_records for select to authenticated using (user_id=(select auth.uid()) or public.is_platform_owner());
create policy "members can submit their own payment evidence"
 on public.payment_records for insert to authenticated
 with check (user_id=(select auth.uid()) and status='pending_review'
  and exists(select 1 from public.subscriptions s where s.id=subscription_id and s.user_id=(select auth.uid()) and s.status='pending_payment'));
create policy "owner reviews payment records"
 on public.payment_records for update to authenticated using (public.is_platform_owner()) with check (public.is_platform_owner());

create table if not exists public.premium_campaigns (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 status text not null default 'draft' check (status in ('draft','pending_approval','active','paused','expired')),
 professional_title text not null default '', service_description text not null default '',
 service_area text not null default '', contact_preferences jsonb not null default '{}'::jsonb,
 approved_template jsonb not null default '{}'::jsonb,
 monthly_post_limit integer not null default 8 check (monthly_post_limit between 0 and 8),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists premium_campaigns_user_idx on public.premium_campaigns(user_id);
alter table public.premium_campaigns enable row level security;
grant select,insert,update on public.premium_campaigns to authenticated;
create policy "members view their own campaigns" on public.premium_campaigns for select to authenticated
 using (user_id=(select auth.uid()) or public.is_platform_owner());
create policy "members create campaign drafts" on public.premium_campaigns for insert to authenticated
 with check (user_id=(select auth.uid()) and status='draft' and monthly_post_limit<=8);
create policy "members edit campaign drafts or paused campaigns" on public.premium_campaigns for update to authenticated
 using (user_id=(select auth.uid()) and status in ('draft','paused'))
 with check (user_id=(select auth.uid()) and status in ('draft','paused') and monthly_post_limit<=8);
create policy "owner manages campaigns" on public.premium_campaigns for all to authenticated
 using (public.is_platform_owner()) with check (public.is_platform_owner());

create table if not exists public.promotion_schedules (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.premium_campaigns(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 scheduled_for timestamptz not null, published_at timestamptz, post_id uuid,
 status text not null default 'scheduled' check (status in ('scheduled','published','skipped','cancelled','failed')),
 created_at timestamptz not null default now()
);
create index if not exists promotion_schedules_due_idx on public.promotion_schedules(status,scheduled_for);
alter table public.promotion_schedules enable row level security;
grant select on public.promotion_schedules to authenticated;
create policy "members view their promotion schedule" on public.promotion_schedules for select to authenticated
 using (user_id=(select auth.uid()) or public.is_platform_owner());
create policy "owner manages promotion schedules" on public.promotion_schedules for all to authenticated
 using (public.is_platform_owner()) with check (public.is_platform_owner());

create table if not exists public.promotion_analytics (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.premium_campaigns(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 event_type text not null check (event_type in ('impression','profile_visit','contact_action','message_enquiry')),
 event_date date not null default current_date, event_count integer not null default 1 check (event_count>0),
 created_at timestamptz not null default now()
);
create index if not exists promotion_analytics_user_date_idx on public.promotion_analytics(user_id,event_date desc);
alter table public.promotion_analytics enable row level security;
grant select on public.promotion_analytics to authenticated;
create policy "members view their own promotion analytics" on public.promotion_analytics for select to authenticated
 using (user_id=(select auth.uid()) or public.is_platform_owner());
create policy "owner manages promotion analytics" on public.promotion_analytics for all to authenticated
 using (public.is_platform_owner()) with check (public.is_platform_owner());

create table if not exists public.verification_applications (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 verification_type text not null check (verification_type in ('individual','business','professional')),
 legal_name text not null, public_business_name text, application_note text not null default '',
 status text not null default 'pending' check (status in ('pending','under_review','needs_information','approved','rejected','withdrawn')),
 submitted_at timestamptz not null default now(), reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id), decision_note text not null default ''
);
create index if not exists verification_applications_user_idx on public.verification_applications(user_id,submitted_at desc);
create index if not exists verification_applications_status_idx on public.verification_applications(status,submitted_at);
alter table public.verification_applications enable row level security;
grant select,insert,update on public.verification_applications to authenticated;
create policy "members view their own verification applications" on public.verification_applications for select to authenticated
 using (user_id=(select auth.uid()) or public.is_platform_owner());
create policy "members submit verification applications" on public.verification_applications for insert to authenticated
 with check (user_id=(select auth.uid()) and status='pending');
create policy "owner reviews verification applications" on public.verification_applications for update to authenticated
 using (public.is_platform_owner()) with check (public.is_platform_owner());

create table if not exists public.verification_documents (
 id uuid primary key default gen_random_uuid(),
 application_id uuid not null references public.verification_applications(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 document_type text not null, storage_path text not null, uploaded_at timestamptz not null default now()
);
create index if not exists verification_documents_application_idx on public.verification_documents(application_id);
alter table public.verification_documents enable row level security;
grant select,insert on public.verification_documents to authenticated;
create policy "members view their own verification document references" on public.verification_documents for select to authenticated
 using (user_id=(select auth.uid()) or public.is_platform_owner());
create policy "members attach documents to their own applications" on public.verification_documents for insert to authenticated
 with check (user_id=(select auth.uid())
  and exists(select 1 from public.verification_applications a where a.id=application_id and a.user_id=(select auth.uid()))
  and split_part(storage_path,'/',1)=(select auth.uid())::text);
create policy "owner manages verification document references" on public.verification_documents for all to authenticated
 using (public.is_platform_owner()) with check (public.is_platform_owner());

create table if not exists public.verification_reviews (
 id uuid primary key default gen_random_uuid(),
 application_id uuid not null references public.verification_applications(id) on delete cascade,
 reviewer_user_id uuid not null references auth.users(id),
 decision text not null check (decision in ('approved','rejected','needs_information')),
 review_note text not null default '', created_at timestamptz not null default now()
);
alter table public.verification_reviews enable row level security;
grant select,insert on public.verification_reviews to authenticated;
create policy "only owner can read verification reviews" on public.verification_reviews for select to authenticated
 using (public.is_platform_owner());
create policy "only owner can create verification reviews" on public.verification_reviews for insert to authenticated
 with check (public.is_platform_owner() and reviewer_user_id=(select auth.uid()));

create table if not exists public.platform_admin_audit (
 id bigint generated always as identity primary key,
 actor_user_id uuid references auth.users(id), action text not null,
 target_type text not null, target_id text, details jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
alter table public.platform_admin_audit enable row level security;
grant select,insert on public.platform_admin_audit to authenticated;
create policy "owner reads admin audit" on public.platform_admin_audit for select to authenticated
 using (public.is_platform_owner());
create policy "owner writes admin audit" on public.platform_admin_audit for insert to authenticated
 with check (public.is_platform_owner() and actor_user_id=(select auth.uid()));

alter table public.got_listings
 add column if not exists is_promoted boolean not null default false,
 add column if not exists promotion_campaign_id uuid references public.premium_campaigns(id) on delete set null,
 add column if not exists promotion_label text not null default '';

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values
 ('area-connect-payment-proofs','area-connect-payment-proofs',false,10485760,array['image/jpeg','image/png','image/webp','application/pdf']),
 ('area-connect-verification-private','area-connect-verification-private',false,15728640,array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict(id) do nothing;

create policy "members upload their own payment proof" on storage.objects for insert to authenticated
 with check (bucket_id='area-connect-payment-proofs' and split_part(name,'/',1)=(select auth.uid())::text);
create policy "members read their own payment proof" on storage.objects for select to authenticated
 using (bucket_id='area-connect-payment-proofs' and (split_part(name,'/',1)=(select auth.uid())::text or public.is_platform_owner()));
create policy "members upload their own verification evidence" on storage.objects for insert to authenticated
 with check (bucket_id='area-connect-verification-private' and split_part(name,'/',1)=(select auth.uid())::text);
create policy "members read their own verification evidence" on storage.objects for select to authenticated
 using (bucket_id='area-connect-verification-private' and (split_part(name,'/',1)=(select auth.uid())::text or public.is_platform_owner()));
