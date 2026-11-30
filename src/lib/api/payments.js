import { requireClient } from '../supabase';

/** One errand's payment as the User ('user') or the Pal ('pal') sees it, or null. */
export async function getErrandPayment(errandId, role) {
  const client = requireClient();
  const { data, error } = await client.rpc('get_errand_payment', {
    errand_to_check: errandId,
    as_role: role,
  });
  if (error) throw error;
  return data || null;
}

/** Payments that still need action for this role. */
export async function getOpenPayments(role) {
  const client = requireClient();
  const { data, error } = await client.rpc('get_open_payments', { as_role: role });
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

/** User: "I've made payment". */
export async function markPaymentSent(errandId) {
  const client = requireClient();
  const { error } = await client.rpc('mark_payment_sent', { errand_to_pay: errandId });
  if (error) throw error;
}

/** Pal: "Yes, I received it". Resolves to the amount added to the wallet. */
export async function confirmPaymentReceived(errandId) {
  const client = requireClient();
  const { data, error } = await client.rpc('confirm_payment_received', {
    errand_to_confirm: errandId,
  });
  if (error) throw error;
  return Number(data) || 0;
}

/** Pal: "No, I have not received it". */
export async function rejectPayment(errandId) {
  const client = requireClient();
  const { error } = await client.rpc('reject_payment', { errand_to_reject: errandId });
  if (error) throw error;
}

/** The Pal's wallet: balance and earnings history. */
export async function getWallet() {
  const client = requireClient();
  const { data, error } = await client.rpc('get_wallet');
  if (error) throw error;
  return data || { available: 0, total: 0, withdrawn: 0, transactions: [] };
}
