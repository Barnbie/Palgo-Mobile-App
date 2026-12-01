import { createClient } from 'npm:@supabase/supabase-js@2';

// Paystack gateway for the app. Authenticates the caller itself (verify_jwt is off).
// Actions: createAccount, verify, simulate (test keys only), banks, resolve, withdraw.
// Secret: PAYSTACK_SECRET_KEY (Supabase > Edge Functions > Secrets).

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors } });

const secretKey = () => Deno.env.get('PAYSTACK_SECRET_KEY') || '';
async function paystack(path: string, init: RequestInit = {}) {
  const response = await fetch('https://api.paystack.co' + path, {
    ...init,
    headers: { Authorization: `Bearer ${secretKey()}`, 'Content-Type': 'application/json' },
  }).catch(() => null);
  const body = await response?.json().catch(() => ({}));
  return { ok: Boolean(response?.ok && body?.status !== false), body: body || {} };
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!secretKey()) return json({ error: 'Payments are not configured yet.' }, 503);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer /i, '');
  const { data: auth } = await admin.auth.getUser(token);
  const user = auth?.user;
  if (!user) return json({ error: 'Sign in first.' }, 401);

  const input = await request.json().catch(() => ({}));
  const action = input.action;

  const loadPayment = async () => {
    const { data } = await admin
      .from('payments').select('*').eq('errand_id', input.errandId).eq('user_id', user.id).maybeSingle();
    return data;
  };

  // ---- Pay-in -----------------------------------------------------------------------------
  if (action === 'createAccount') {
    const payment = await loadPayment();
    if (!payment) return json({ error: 'No payment found for this errand.' }, 404);
    if (payment.status === 'confirmed') return json({ status: 'confirmed' });
    const fresh = payment.account_expires_at && new Date(payment.account_expires_at).getTime() > Date.now() + 120000;
    if (payment.provider === 'paystack' && payment.account && fresh) return json({ status: payment.status, account: payment.account, expiresAt: payment.account_expires_at });
    if (!(Number(payment.amount) > 0)) return json({ error: 'Nothing to pay for this errand.' }, 400);

    const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const reference = `pgp_${payment.id.replace(/-/g, '').slice(0, 16)}_${Date.now().toString(36)}`;
    const charge = await paystack('/charge', {
      method: 'POST',
      body: JSON.stringify({
        email: user.email,
        amount: Math.round(Number(payment.amount) * 100),
        reference,
        bank_transfer: { account_expires_at: expires },
        metadata: { payment_id: payment.id, errand_id: payment.errand_id },
      }),
    });
    const d = charge.body?.data;
    if (!charge.ok || !d?.account_number) {
      console.error('charge failed', JSON.stringify(charge.body));
      return json({ error: charge.body?.message || 'Could not create a payment account. Try again.' }, 502);
    }
    const account = { bank: d.bank?.name, number: d.account_number, name: d.account_name };
    const expiresAt = d.account_expires_at || expires;
    await admin.from('payments').update({
      provider: 'paystack', provider_ref: d.reference || reference, account, account_expires_at: expiresAt,
    }).eq('id', payment.id);
    return json({ status: payment.status, account, expiresAt });
  }

  if (action === 'verify' || action === 'simulate') {
    const payment = await loadPayment();
    if (!payment) return json({ error: 'No payment found for this errand.' }, 404);
    if (payment.status === 'confirmed') return json({ status: 'confirmed' });
    if (!payment.provider_ref) return json({ status: payment.status });
    let paid = 0;
    if (action === 'simulate') {
      if (!secretKey().startsWith('sk_test')) return json({ error: 'Not available.' }, 403);
      paid = Number(payment.amount);
    } else {
      const check = await paystack(`/transaction/verify/${encodeURIComponent(payment.provider_ref)}`);
      if (check.ok && check.body?.data?.status === 'success') paid = Number(check.body.data.amount) / 100;
    }
    if (paid > 0) await admin.rpc('settle_payment', { payment_ref: payment.provider_ref, paid_amount: paid });
    const { data: after } = await admin.from('payments').select('status').eq('id', payment.id).maybeSingle();
    return json({ status: after?.status || payment.status });
  }

  // ---- Withdrawals ------------------------------------------------------------------------
  if (action === 'banks') {
    const result = await paystack('/bank?country=nigeria&currency=NGN&perPage=200');
    if (!result.ok) return json({ error: 'Could not load banks.' }, 502);
    const seen = new Set<string>();
    const banks = (result.body.data || [])
      .filter((b: { code: string }) => !seen.has(b.code) && seen.add(b.code))
      .map((b: { name: string; code: string }) => ({ name: b.name, code: b.code }))
      .sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name));
    return json({ banks });
  }

  if (action === 'resolve') {
    const number = String(input.accountNumber || '').replace(/\D/g, '');
    if (number.length !== 10 || !input.bankCode) return json({ error: 'Enter a 10-digit account number.' }, 400);
    const result = await paystack(`/bank/resolve?account_number=${number}&bank_code=${encodeURIComponent(input.bankCode)}`);
    if (!result.ok) return json({ error: 'We could not find that account.' }, 404);
    return json({ accountName: result.body.data?.account_name });
  }

  if (action === 'withdraw') {
    const { data: pal } = await admin.from('pal_profiles').select('id').eq('id', user.id).maybeSingle();
    if (!pal) return json({ error: 'Only Pals can withdraw.' }, 403);
    const amount = Math.round(Number(input.amount) * 100) / 100;
    if (!(amount >= 100)) return json({ error: 'The minimum withdrawal is ₦100.' }, 400);
    const number = String(input.accountNumber || '').replace(/\D/g, '');
    const resolved = await paystack(`/bank/resolve?account_number=${number}&bank_code=${encodeURIComponent(input.bankCode)}`);
    const accountName = resolved.body?.data?.account_name;
    if (!resolved.ok || !accountName) return json({ error: 'We could not verify that bank account.' }, 400);

    const reference = `pgw_${crypto.randomUUID().replace(/-/g, '')}`;
    const { error: reserveError } = await admin.rpc('reserve_withdrawal', {
      for_pal: user.id, amt: amount, bank_code: input.bankCode, bank_name: input.bankName || null,
      acct_number: number, acct_name: accountName, ref: reference,
    });
    if (reserveError) return json({ error: reserveError.message.includes('Insufficient') ? 'Your wallet balance is too low.' : 'Could not start the withdrawal.' }, 400);

    const fail = async (message: string) => {
      await admin.rpc('finish_withdrawal', { ref: reference, ok: false });
      return json({ error: message }, 502);
    };
    const recipient = await paystack('/transferrecipient', {
      method: 'POST',
      body: JSON.stringify({ type: 'nuban', name: accountName, account_number: number, bank_code: input.bankCode, currency: 'NGN' }),
    });
    const code = recipient.body?.data?.recipient_code;
    if (!recipient.ok || !code) return fail('Could not set up the transfer. Your money is back in your wallet.');
    const transfer = await paystack('/transfer', {
      method: 'POST',
      body: JSON.stringify({ source: 'balance', amount: Math.round(amount * 100), recipient: code, reference, reason: 'PalGo withdrawal' }),
    });
    if (!transfer.ok && secretKey().startsWith('sk_test') && transfer.body?.code === 'transfer_unavailable') {
      // Test mode on a Starter business: Paystack refuses payouts, so pretend it worked to test the flow.
      await admin.rpc('finish_withdrawal', { ref: reference, ok: true });
      return json({ status: 'success', accountName, simulated: true });
    }
    if (!transfer.ok) {
      console.error('transfer failed', JSON.stringify(transfer.body));
      return fail(transfer.body?.message || 'The transfer failed. Your money is back in your wallet.');
    }
    const state = transfer.body?.data?.status;
    await admin.from('withdrawals').update({ transfer_code: transfer.body?.data?.transfer_code || null }).eq('reference', reference);
    if (state === 'otp') return fail('Transfers need OTP approval in Paystack. Turn it off in Paystack settings, then try again.');
    if (state === 'success') await admin.rpc('finish_withdrawal', { ref: reference, ok: true });
    return json({ status: state === 'success' ? 'success' : 'pending', accountName });
  }

  return json({ error: 'Unknown action.' }, 400);
});
