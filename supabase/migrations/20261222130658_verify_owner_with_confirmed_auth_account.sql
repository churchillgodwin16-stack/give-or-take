-- Owner access requires the allowlisted email to belong to a confirmed Supabase Auth user.
-- The function is SECURITY DEFINER only to read auth.users safely; it returns a boolean,
-- pins search_path, checks auth.uid(), and is executable only by authenticated users.
create or replace function public.is_platform_owner()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.platform_owner_allowlist o
    join auth.users u on u.id = (select auth.uid())
    where lower(o.email) = lower(u.email)
      and u.email_confirmed_at is not null
  );
$$;
revoke all on function public.is_platform_owner() from public;
revoke execute on function public.is_platform_owner() from anon;
grant execute on function public.is_platform_owner() to authenticated;

drop policy if exists "owner can read own allowlist entry" on public.platform_owner_allowlist;
create policy "owner can read own allowlist entry"
  on public.platform_owner_allowlist for select to authenticated
  using (lower(email) = lower((select auth.jwt() ->> 'email')) and public.is_platform_owner());
