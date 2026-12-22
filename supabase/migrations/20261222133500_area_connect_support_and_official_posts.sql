alter table public.got_listings
  add column if not exists is_official boolean not null default false;

alter table public.got_listings
  drop constraint if exists got_listings_category_check;
alter table public.got_listings
  add constraint got_listings_category_check
  check (category = any (array[
    'jobs_employment','people_professionals','business_partnerships',
    'education_training','projects_contracts','products_resources','official_updates'
  ]::text[]));

drop policy if exists "got members create own listings" on public.got_listings;
create policy "got members create own listings"
on public.got_listings for insert to authenticated
with check (
  (select auth.uid()) = owner_user_id
  and (not is_official or (select public.is_platform_owner()))
);

create table if not exists public.area_connect_support_messages (
  id uuid primary key default gen_random_uuid(),
  sender_user_id uuid references auth.users(id) on delete set null,
  sender_name text not null default '',
  sender_email text not null default '',
  message text not null,
  status text not null default 'new' check (status in ('new','read','replied','closed')),
  owner_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint area_connect_support_name_length check (char_length(trim(sender_name)) <= 100),
  constraint area_connect_support_email_length check (char_length(trim(sender_email)) <= 254),
  constraint area_connect_support_message_length check (char_length(trim(message)) between 5 and 5000)
);

alter table public.area_connect_support_messages enable row level security;
grant insert on public.area_connect_support_messages to anon, authenticated;
grant select, update on public.area_connect_support_messages to authenticated;

drop policy if exists "Anyone can send Area Connect support messages" on public.area_connect_support_messages;
create policy "Anyone can send Area Connect support messages"
on public.area_connect_support_messages for insert to anon, authenticated
with check (
  (sender_user_id is null or sender_user_id = (select auth.uid()))
  and char_length(trim(message)) between 5 and 5000
  and char_length(trim(sender_name)) <= 100
  and char_length(trim(sender_email)) <= 254
);

drop policy if exists "Only Area Connect owner can read support messages" on public.area_connect_support_messages;
create policy "Only Area Connect owner can read support messages"
on public.area_connect_support_messages for select to authenticated
using ((select public.is_platform_owner()));

drop policy if exists "Only Area Connect owner can update support messages" on public.area_connect_support_messages;
create policy "Only Area Connect owner can update support messages"
on public.area_connect_support_messages for update to authenticated
using ((select public.is_platform_owner()))
with check ((select public.is_platform_owner()));
