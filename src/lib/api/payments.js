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

/** Calls the Paystack gateway (Supabase edge function) and returns its JSON, or throws a readable error. */
async function gateway(body) {
  const client = requireClient();
  const { data, error } = await client.functions.invoke('payments-api', { body });
  if (error) {
    let message = '';
    try {
      message = (await error.context?.json?.())?.error || '';
    } catch {
      // not JSON
    }
    throw new Error(message || 'Could not reach the payment service. Check your connection.');
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

/** User: the bank account to pay this errand into (issued per errand). */
export const createPaymentAccount = (errandId) => gateway({ action: 'createAccount', errandId });

/** User: ask the payment service whether the transfer has arrived. Resolves to the payment status. */
export const verifyPayment = (errandId) => gateway({ action: 'verify', errandId });

/** Development builds only (test keys): pretend the transfer arrived. */
export const simulatePayment = (errandId) => gateway({ action: 'simulate', errandId });

/** Pal: Nigerian banks for withdrawals. */
export const listBanks = async () => (await gateway({ action: 'banks' })).banks || [];

/** Pal: the account holder's name for a bank + account number. */
export const resolveBankAccount = async (bankCode, accountNumber) =>
  (await gateway({ action: 'resolve', bankCode, accountNumber })).accountName;

/** Pal: withdraw wallet money to a bank account. */
export const withdrawToBank = ({ amount, bankCode, bankName, accountNumber }) =>
  gateway({ action: 'withdraw', amount, bankCode, bankName, accountNumber });
