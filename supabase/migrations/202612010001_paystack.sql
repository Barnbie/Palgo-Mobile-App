-- Paystack: a per-errand bank account for each payment, automatic settlement when the transfer
-- lands (webhook), and Pal withdrawals. Only the edge functions (service role) call the settle/
-- withdraw helpers; the app never touches them directly.

alter table public.payments
  add column if not exists provider text not null default 'manual',
  add column if not exists provider_ref text unique,
  add column if not exists account jsonb,
  add column if not exists account_expires_at timestamptz;

-- Settlement: the User's transfer was received. Credits the Pal (minus commission) and notifies both.
create or replace function public.settle_payment(payment_ref text, paid_amount numeric)
returns text language plpgsql security definer set search_path = '' as $$
declare p public.payments; e public.errands;
begin
  select * into p from public.payments where provider_ref = payment_ref for update;
  if not found then return 'unknown'; end if;
  if p.status = 'confirmed' then return 'already'; end if;
  if paid_amount < p.amount then return 'short'; end if;
  update public.payments
    set status = 'confirmed', user_paid_at = coalesce(user_paid_at, now()), confirmed_at = now()
    where id = p.id;
  insert into public.wallet_transactions(pal_id, errand_id, kind, amount, gross, commission)
  values (p.pal_id, p.errand_id, 'earning', p.pal_amount, p.amount, p.commission_amount)
  on conflict (errand_id, kind) do nothing;
  select * into e from public.errands where id = p.errand_id;
  insert into public.notifications(user_id, role, title, body, data) values
    (p.pal_id, 'pal', 'Payment received',
     '₦' || to_char(p.pal_amount, 'FM999,999,990') || ' has been added to your wallet for "' || left(e.title, 60) || '".',
     jsonb_build_object('errand_id', p.errand_id, 'type', 'payment')),
    (p.user_id, 'user', 'Payment confirmed',
     'Your payment of ₦' || to_char(p.amount, 'FM999,999,990') || ' for "' || left(e.title, 60) || '" was received. Thank you!',
     jsonb_build_object('errand_id', p.errand_id, 'type', 'payment'));
  return 'settled';
end $$;

-- Withdrawals ---------------------------------------------------------------------------------
create table if not exists public.withdrawals (
  id uuid primary key default gen_random_uuid(),
  pal_id uuid not null references auth.users(id) on delete cascade,
  amount numeric not null check (amount > 0),
  bank_code text not null,
  bank_name text,
  account_number text not null,
  account_name text,
  reference text not null unique,
  transfer_code text,
  status text not null default 'pending' check (status in ('pending', 'success', 'failed')),
  created_at timestamptz not null default now()
);
alter table public.withdrawals enable row level security;
drop policy if exists withdrawals_pal_read on public.withdrawals;
create policy withdrawals_pal_read on public.withdrawals for select to authenticated
  using (pal_id = auth.uid());

-- Reserves the money (debits the wallet) before the transfer is attempted.
create or replace function public.reserve_withdrawal(
  for_pal uuid, amt numeric, bank_code text, bank_name text, acct_number text, acct_name text, ref text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare bal numeric; wid uuid;
begin
  perform pg_advisory_xact_lock(hashtext(for_pal::text));
  select coalesce(sum(amount), 0) into bal from public.wallet_transactions where pal_id = for_pal;
  if amt <= 0 or amt > bal then raise exception 'Insufficient wallet balance.'; end if;
  insert into public.withdrawals(pal_id, amount, bank_code, bank_name, account_number, account_name, reference)
  values (for_pal, amt, bank_code, bank_name, acct_number, acct_name, ref) returning id into wid;
  insert into public.wallet_transactions(pal_id, kind, amount, note)
  values (for_pal, 'withdrawal', -amt, 'Withdrawal ' || ref);
  return wid;
end $$;

-- Final outcome of a withdrawal; failures/reversals put the money back.
create or replace function public.finish_withdrawal(ref text, ok boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare w public.withdrawals;
begin
  select * into w from public.withdrawals where reference = ref for update;
  if not found or w.status <> 'pending' then return; end if;
  update public.withdrawals set status = case when ok then 'success' else 'failed' end where id = w.id;
  if not ok then
    insert into public.wallet_transactions(pal_id, kind, amount, note)
    values (w.pal_id, 'withdrawal', w.amount, 'Withdrawal ' || ref || ' reversed');
  end if;
  insert into public.notifications(user_id, role, title, body, data)
  values (w.pal_id, 'pal',
          case when ok then 'Withdrawal sent' else 'Withdrawal failed' end,
          case when ok then '₦' || to_char(w.amount, 'FM999,999,990') || ' was sent to ' || coalesce(w.bank_name, 'your bank') || '.'
               else 'Your withdrawal of ₦' || to_char(w.amount, 'FM999,999,990') || ' failed and was returned to your wallet.' end,
          jsonb_build_object('type', 'withdrawal'));
end $$;

-- Payment account now comes from the payment row (per errand) when Paystack issued one.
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
    'provider', p.provider, 'paidAt', p.user_paid_at, 'confirmedAt', p.confirmed_at
  ) || case when as_role = 'pal'
         then jsonb_build_object('commissionRate', p.commission_rate, 'commission', p.commission_amount, 'palAmount', p.pal_amount)
         else '{}'::jsonb end;
end $$;
revoke all on function public.get_errand_payment(uuid, text) from public, anon;
grant execute on function public.get_errand_payment(uuid, text) to authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.settle_payment(text,numeric)',
    'public.reserve_withdrawal(uuid,numeric,text,text,text,text,text)',
    'public.finish_withdrawal(text,boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
