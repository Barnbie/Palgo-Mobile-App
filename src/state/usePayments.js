import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import {
  confirmPaymentReceived,
  getOpenPayments,
  getWallet,
  rejectPayment,
} from '../lib/api/payments';
import { supabase } from '../lib/supabase';

const REFRESH_MS = 8000;
const EMPTY_WALLET = { available: 0, total: 0, withdrawn: 0 };
const naira = (value) => `₦${Number(value || 0).toLocaleString('en-NG')}`;

/** A wallet history entry in the shape the wallet screens already show. */
function toRow(item) {
  const earning = item.kind === 'earning';
  const date = item.createdAt ? new Date(item.createdAt) : null;
  return {
    id: item.id,
    name: earning
      ? item.title || 'Errand payment'
      : item.amount > 0
        ? 'Withdrawal returned'
        : 'Withdrawal',
    meta: date ? date.toLocaleString() : '',
    amount: `${item.amount >= 0 ? '+' : '-'}${naira(Math.abs(item.amount))}`,
    status: earning || item.amount > 0 ? 'Received' : 'Withdrawn',
    color: item.amount >= 0 ? '#16A34A' : undefined,
    reference: String(item.id || '')
      .slice(0, 8)
      .toUpperCase(),
    detail:
      earning && item.gross != null
        ? `Errand fee ${naira(item.gross)} − PalGo fee ${naira(item.commission)}`
        : '',
  };
}

/**
 * Payments for the signed-in profile: open payments that need action (the User's unpaid
 * errands, the Pal's "did you receive it?") and the Pal's wallet. Checked every few seconds.
 */
export function usePayments({ role, authUserId, notify }) {
  const [openPayments, setOpenPayments] = useState([]);
  const [wallet, setWallet] = useState(EMPTY_WALLET);
  const [transactions, setTransactions] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const signedIn = Boolean(role && authUserId && supabase);

  const refreshPayments = useCallback(async () => {
    if (!signedIn) return;
    try {
      setOpenPayments(await getOpenPayments(role));
      if (role === 'pal') {
        const data = await getWallet();
        setWallet({
          available: Number(data.available) || 0,
          total: Number(data.total) || 0,
          withdrawn: Number(data.withdrawn) || 0,
        });
        setTransactions((data.transactions || []).map(toRow));
      }
    } catch {
      // Keep what we have; the next check tries again.
    }
    setLoaded(true);
  }, [role, signedIn]);

  useEffect(() => {
    if (!signedIn) {
      setOpenPayments([]);
      setWallet(EMPTY_WALLET);
      setTransactions([]);
      setLoaded(false);
      return undefined;
    }
    refreshPayments();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') refreshPayments();
    }, REFRESH_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshPayments();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [signedIn, refreshPayments]);

  async function palConfirmsPayment(errandId) {
    try {
      const credited = await confirmPaymentReceived(errandId);
      notify(`Payment confirmed. ${naira(credited)} added to your wallet.`);
    } catch (error) {
      notify(error?.message || 'Could not confirm the payment.');
    }
    refreshPayments();
  }

  async function palRejectsPayment(errandId) {
    try {
      await rejectPayment(errandId);
      notify('We told your User the payment has not arrived.');
    } catch (error) {
      notify(error?.message || 'Could not update the payment.');
    }
    refreshPayments();
  }

  return {
    openPayments,
    wallet,
    loaded,
    transactions,
    refreshPayments,
    palConfirmsPayment,
    palRejectsPayment,
  };
}
