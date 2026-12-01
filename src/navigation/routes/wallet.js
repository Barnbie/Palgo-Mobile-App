import React from 'react';
import {
  DateFilter,
  PalWalletLatest,
  TransactionDetails,
  WalletTransactions,
} from '../../features/wallet/screens';
import { LoadingScreen } from '../../components/LoadingScreen';
import { WithdrawScreen } from '../../features/payments/withdraw';

export const walletRoutes = {
  withdraw: (c) => {
    const back = () => c.go('wallet');
    return {
      back,
      view: (
        <WithdrawScreen
          balance={Number(c.wallet?.available) || 0}
          pin={c.palPin}
          onBack={back}
          onDone={back}
          onSetPin={() => c.go('profile-pin')}
        />
      ),
    };
  },

  wallet: (c) => ({
    back: () => c.go('home'),
    view: !c.walletLoaded ? (
      <LoadingScreen onBack={() => c.go('home')} />
    ) : (
      <PalWalletLatest
        wallet={c.wallet}
        transactions={c.walletTransactions}
        profileDetails={c.profileDetails}
        onWithdraw={() => c.go('withdraw')}
        onTransactions={() => c.go('wallet-transactions')}
        onOpenTransaction={(transaction) => {
          c.setSelectedTransaction(transaction);
          c.go('wallet-transaction-detail');
        }}
        onNotify={() => c.go('notifications')}
        onBack={() => c.go('home')}
      />
    ),
  }),

  'wallet-transactions': (c) => {
    const back = () => c.go('wallet');
    return {
      back,
      view: (
        <WalletTransactions
          transactions={c.walletTransactions}
          onBack={back}
          onFilter={() => c.go('wallet-filter')}
          onOpen={(transaction) => {
            c.setSelectedTransaction(transaction);
            c.go('wallet-transaction-detail');
          }}
        />
      ),
    };
  },

  'wallet-transaction-detail': (c) => {
    const back = () => c.go('wallet-transactions');
    return { back, view: <TransactionDetails transaction={c.selectedTransaction} onBack={back} /> };
  },

  'wallet-filter': (c) => {
    const back = () => c.go('wallet-transactions');
    return { back, view: <DateFilter title="Filter transactions" onBack={back} /> };
  },
};
