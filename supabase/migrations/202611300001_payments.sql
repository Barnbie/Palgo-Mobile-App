-- Payments: the User pays the agreed fee by transfer, taps "I've made payment", the Pal confirms
-- they received it, and only then is the Pal's wallet credited with the fee minus PalGo's 10%.
-- The payment account shown to the User comes from app_settings.payment_account
-- ({"bank": "...", "number": "...", "name": "..."}); a payment provider can fill it per errand later.

insert into public.app_settings(key, value) values ('commission_rate', '0.10'::jsonb)
on conflict (key) do nothing;

create or replace function public.commission_rate()
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::numeric from public.app_settings where key = 'commission_rate'), 0.10);
$$;

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  errand_id uuid not null unique references public.errands(id) on delete cascade,
  user_id uuid not null references auth.users(id),
  pal_id uuid not null references auth.users(id),
  amount numeric not null check (amount >= 0),
  commission_rate numeric not null,
  commission_amount numeric not null,
  pal_amount numeric not null,
  status text not null default 'awaiting_payment' check (status in ('awaiting_payment', 'user_paid', 'confirmed')),
  user_paid_at timestamptz,
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.payments enable row level security;
drop policy if exists payments_members_read on public.payments;
create policy payments_members_read on public.payments for select to authenticated
  using (user_id = auth.uid() or pal_id = auth.uid());

create table if not exists public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  pal_id uuid not null references auth.users(id) on delete cascade,
  errand_id uuid references public.errands(id) on delete set null,
  kind text not null check (kind in ('earning', 'withdrawal')),
  amount numeric not null,          -- earning: +pal_amount, withdrawal: -amount
  gross numeric,                    -- what the User paid
  commission numeric,               -- PalGo's share
  note text,
  created_at timestamptz not null default now(),
  unique (errand_id, kind)
);
alter table public.wallet_transactions enable row level security;
drop policy if exists wallet_pal_read on public.wallet_transactions;
create policy wallet_pal_read on public.wallet_transactions for select to authenticated
  using (pal_id = auth.uid());

-- A payment is created the moment the User confirms the errand is complete.
create or replace function public.create_payment_on_complete()
returns trigger language plpgsql security definer set search_path = '' as $$
declare rate numeric := public.commission_rate(); fee numeric := coalesce(new.amount, 0);
begin
  if new.status = 'completed' and old.status is distinct from 'completed' and new.pal_id is not null then
    insert into public.payments(errand_id, user_id, pal_id, amount, commission_rate, commission_amount, pal_amount)
    values (new.id, new.requester_id, new.pal_id, fee, rate, round(fee * rate, 2), fee - round(fee * rate, 2))
    on conflict (errand_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists errands_create_payment on public.errands;
create trigger errands_create_payment after update on public.errands
  for each row execute function public.create_payment_on_complete();

-- Errands that were already completed before payments existed.
insert into public.payments(errand_id, user_id, pal_id, amount, commission_rate, commission_amount, pal_amount)
select e.id, e.requester_id, e.pal_id, coalesce(e.amount, 0), public.commission_rate(),
       round(coalesce(e.amount, 0) * public.commission_rate(), 2),
       coalesce(e.amount, 0) - round(coalesce(e.amount, 0) * public.commission_rate(), 2)
from public.errands e where e.status = 'completed' and e.pal_id is not null
on conflict (errand_id) do nothing;

-- One errand's payment, as seen by the User or the Pal. The Pal also sees their share.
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
  select value into acct from public.app_settings where key = 'payment_account';
  if as_role = 'user' then
    select full_name into other_name from public.pal_profiles where id = p.pal_id;
  else
    select full_name into other_name from public.user_profiles where id = p.user_id;
  end if;
  return jsonb_build_object(
    'errandId', p.errand_id, 'title', e.title, 'status', p.status, 'amount', p.amount,
    'otherName', other_name, 'account', acct,
    'paidAt', p.user_paid_at, 'confirmedAt', p.confirmed_at
  ) || case when as_role = 'pal'
         then jsonb_build_object('commissionRate', p.commission_rate, 'commission', p.commission_amount, 'palAmount', p.pal_amount)
         else '{}'::jsonb end;
end $$;

-- Payments that still need action: the User's unpaid/unconfirmed ones, or the Pal's "did you receive it?".
create or replace function public.get_open_payments(as_role text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'errandId', p.errand_id, 'title', e.title, 'status', p.status, 'amount', p.amount,
      'otherName', case when as_role = 'user'
        then (select full_name from public.pal_profiles where id = p.pal_id)
        else (select full_name from public.user_profiles where id = p.user_id) end
    ) order by p.created_at desc), '[]'::jsonb)
  from public.payments p join public.errands e on e.id = p.errand_id
  where case when as_role = 'user' then p.user_id = auth.uid() and p.status in ('awaiting_payment', 'user_paid')
             when as_role = 'pal' then p.pal_id = auth.uid() and p.status = 'user_paid'
             else false end;
$$;

create or replace function public.mark_payment_sent(errand_to_pay uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.payments; e public.errands;
begin
  select * into p from public.payments where errand_id = errand_to_pay and user_id = auth.uid();
  if not found then raise exception 'This payment is not yours.'; end if;
  if p.status <> 'awaiting_payment' then return; end if;
  update public.payments set status = 'user_paid', user_paid_at = now() where id = p.id;
  select * into e from public.errands where id = p.errand_id;
  insert into public.notifications(user_id, role, title, body, data)
  values (p.pal_id, 'pal', 'Payment sent',
          'Your User says they paid ' || to_char(p.amount, 'FM999,999,990') || ' for "' || left(e.title, 60) || '". Please confirm you received it.',
          jsonb_build_object('errand_id', p.errand_id, 'type', 'payment'));
end $$;

create or replace function public.confirm_payment_received(errand_to_confirm uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.payments; e public.errands;
begin
  select * into p from public.payments where errand_id = errand_to_confirm and pal_id = auth.uid();
  if not found then raise exception 'This payment is not yours.'; end if;
  if p.status <> 'user_paid' then raise exception 'The User has not marked this payment as sent yet.'; end if;
  update public.payments set status = 'confirmed', confirmed_at = now() where id = p.id;
  insert into public.wallet_transactions(pal_id, errand_id, kind, amount, gross, commission)
  values (p.pal_id, p.errand_id, 'earning', p.pal_amount, p.amount, p.commission_amount)
  on conflict (errand_id, kind) do nothing;
  select * into e from public.errands where id = p.errand_id;
  insert into public.notifications(user_id, role, title, body, data)
  values (p.user_id, 'user', 'Payment confirmed',
          'Your Pal confirmed they received your payment for "' || left(e.title, 60) || '". Thank you!',
          jsonb_build_object('errand_id', p.errand_id, 'type', 'payment'));
end $$;

create or replace function public.reject_payment(errand_to_reject uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.payments; e public.errands;
begin
  select * into p from public.payments where errand_id = errand_to_reject and pal_id = auth.uid();
  if not found then raise exception 'This payment is not yours.'; end if;
  if p.status <> 'user_paid' then return; end if;
  update public.payments set status = 'awaiting_payment', user_paid_at = null where id = p.id;
  select * into e from public.errands where id = p.errand_id;
  insert into public.notifications(user_id, role, title, body, data)
  values (p.user_id, 'user', 'Payment not received',
          'Your Pal has not received the payment for "' || left(e.title, 60) || '" yet. Please check your transfer.',
          jsonb_build_object('errand_id', p.errand_id, 'type', 'payment'));
end $$;

-- The Pal's wallet: balance and history.
create or replace function public.get_wallet()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'available', coalesce(sum(w.amount), 0),
    'total', coalesce(sum(w.amount) filter (where w.kind = 'earning'), 0),
    'withdrawn', coalesce(-sum(w.amount) filter (where w.kind = 'withdrawal'), 0),
    'transactions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'kind', t.kind, 'amount', t.amount, 'gross', t.gross, 'commission', t.commission,
        'title', e.title, 'createdAt', t.created_at) order by t.created_at desc)
      from (select * from public.wallet_transactions where pal_id = auth.uid() order by created_at desc limit 100) t
      left join public.errands e on e.id = t.errand_id), '[]'::jsonb))
  from public.wallet_transactions w where w.pal_id = auth.uid();
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.commission_rate()', 'public.get_errand_payment(uuid,text)', 'public.get_open_payments(text)',
    'public.mark_payment_sent(uuid)', 'public.confirm_payment_received(uuid)',
    'public.reject_payment(uuid)', 'public.get_wallet()'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- The Pal's open payments include their share; confirming returns the amount credited.
create or replace function public.get_open_payments(as_role text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'errandId', p.errand_id, 'title', e.title, 'status', p.status, 'amount', p.amount,
      'otherName', case when as_role = 'user'
        then (select full_name from public.pal_profiles where id = p.pal_id)
        else (select full_name from public.user_profiles where id = p.user_id) end
    ) || case when as_role = 'pal' then jsonb_build_object('palAmount', p.pal_amount) else '{}'::jsonb end
    order by p.created_at desc), '[]'::jsonb)
  from public.payments p join public.errands e on e.id = p.errand_id
  where case when as_role = 'user' then p.user_id = auth.uid() and p.status in ('awaiting_payment', 'user_paid')
             when as_role = 'pal' then p.pal_id = auth.uid() and p.status = 'user_paid'
             else false end;
$$;

drop function if exists public.confirm_payment_received(uuid);
create or replace function public.confirm_payment_received(errand_to_confirm uuid)
returns numeric language plpgsql security definer set search_path = '' as $$
declare p public.payments; e public.errands;
begin
  select * into p from public.payments where errand_id = errand_to_confirm and pal_id = auth.uid();
  if not found then raise exception 'This payment is not yours.'; end if;
  if p.status = 'confirmed' then return p.pal_amount; end if;
  if p.status <> 'user_paid' then raise exception 'The User has not marked this payment as sent yet.'; end if;
  update public.payments set status = 'confirmed', confirmed_at = now() where id = p.id;
  insert into public.wallet_transactions(pal_id, errand_id, kind, amount, gross, commission)
  values (p.pal_id, p.errand_id, 'earning', p.pal_amount, p.amount, p.commission_amount)
  on conflict (errand_id, kind) do nothing;
  select * into e from public.errands where id = p.errand_id;
  insert into public.notifications(user_id, role, title, body, data)
  values (p.user_id, 'user', 'Payment confirmed',
          'Your Pal confirmed they received your payment for "' || left(e.title, 60) || '". Thank you!',
          jsonb_build_object('errand_id', p.errand_id, 'type', 'payment'));
  return p.pal_amount;
end $$;
revoke all on function public.confirm_payment_received(uuid) from public, anon;
grant execute on function public.confirm_payment_received(uuid) to authenticated;
