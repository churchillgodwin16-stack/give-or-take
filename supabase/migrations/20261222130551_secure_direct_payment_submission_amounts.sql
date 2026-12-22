-- Enforce plan prices and prevent mismatched or cross-member direct payment submissions.
drop policy if exists "members can request their own premium subscription" on public.subscriptions;
create policy "members can request their own premium subscription"
  on public.subscriptions for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'pending_payment'
    and plan_code = 'premium'
    and renewal_opt_in = false
    and exists (
      select 1 from public.membership_plans p
      where p.plan_code = subscriptions.plan_code
        and p.is_active = true
        and amount_ngn = case when billing_period = 'annual' then p.annual_price_ngn else p.monthly_price_ngn end
    )
  );
create unique index if not exists one_pending_premium_subscription_per_member
  on public.subscriptions(user_id) where status = 'pending_payment';

drop policy if exists "members can submit their own payment evidence" on public.payment_records;
create policy "members can submit their own payment evidence"
  on public.payment_records for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'pending_review'
    and (proof_storage_path is null or split_part(proof_storage_path, '/', 1) = (select auth.uid())::text)
    and exists (
      select 1 from public.subscriptions s
      where s.id = subscription_id
        and s.user_id = (select auth.uid())
        and s.status = 'pending_payment'
        and s.amount_ngn = payment_records.amount_ngn
    )
  );
