import { createClient } from 'npm:@supabase/supabase-js@2';

// Paystack calls this when a transfer lands or a payout finishes.
// Set it in Paystack > Settings > API Keys & Webhooks (test webhook URL).
// Authenticated by the x-paystack-signature header (HMAC SHA-512 of the body with the secret key).

const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const secret = Deno.env.get('PAYSTACK_SECRET_KEY');
  if (!secret) return new Response('Not configured', { status: 503 });
  const raw = await request.text();
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  const expected = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)));
  if (expected !== request.headers.get('x-paystack-signature')) return new Response('Forbidden', { status: 403 });

  const event = JSON.parse(raw);
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  const data = event.data || {};
  if (event.event === 'charge.success' && data.reference) {
    await admin.rpc('settle_payment', { payment_ref: data.reference, paid_amount: Number(data.amount) / 100 });
  } else if (event.event === 'transfer.success' && data.reference) {
    await admin.rpc('finish_withdrawal', { ref: data.reference, ok: true });
  } else if ((event.event === 'transfer.failed' || event.event === 'transfer.reversed') && data.reference) {
    await admin.rpc('finish_withdrawal', { ref: data.reference, ok: false });
  }
  return new Response('ok');
});
