-- The payment screen needs to know how long a payment has been waiting.
create or replace function public.get_errand_payment(errand_to_check uuid, as_role text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p public.payments; e public.errands; acct jsonb; other_name text;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into p from public.payments where errand_id = errand_to_check;
  if not found
     or not ((as_role = 'user' and p.user_id = auth.uid()) or (as_role = 'pal' and p.pal_id = auth.uid())) then
    return null;
  end if;
  select * into e from public.errands where id = errand_to_check;
  acct := coalesce(p.account, (select value from public.app_settings where key = 'payment_account'));
  if as_role = 'user' then
    select full_name into other_name from public.pal_profiles where id = p.pal_id;
  else
    select full_name into other_name from public.user_profiles where id = p.user_id;
  end if;
  return jsonb_build_object(
    'errandId', p.errand_id, 'title', e.title, 'status', p.status, 'amount', p.amount,
    'otherName', other_name, 'account', acct, 'accountExpiresAt', p.account_expires_at,
    'provider', p.provider, 'createdAt', p.created_at, 'paidAt', p.user_paid_at, 'confirmedAt', p.confirmed_at
  ) || case when as_role = 'pal'
         then jsonb_build_object('commissionRate', p.commission_rate, 'commission', p.commission_amount, 'palAmount', p.pal_amount)
         else '{}'::jsonb end;
end $$;
