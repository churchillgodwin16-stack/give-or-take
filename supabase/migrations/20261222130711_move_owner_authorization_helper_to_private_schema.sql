-- Keep the SECURITY DEFINER owner lookup in a non-exposed schema.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.is_platform_owner()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.platform_owner_allowlist o
    join auth.users u on u.id = (select auth.uid())
    where lower(o.email) = lower(u.email) and u.email_confirmed_at is not null
  );
$$;
revoke all on function private.is_platform_owner() from public;
revoke execute on function private.is_platform_owner() from anon;
grant execute on function private.is_platform_owner() to authenticated;

create or replace function public.is_platform_owner()
returns boolean language sql stable security invoker set search_path = public, private
as $$ select private.is_platform_owner(); $$;
revoke all on function public.is_platform_owner() from public;
revoke execute on function public.is_platform_owner() from anon;
grant execute on function public.is_platform_owner() to authenticated;
