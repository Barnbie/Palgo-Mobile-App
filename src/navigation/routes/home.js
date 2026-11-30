import React from 'react';
import { UserHomeLatest } from '../../features/home/screens';
import { availableForPal } from '../../lib/mappers';

/** The home screen is also the fallback for any unknown screen id. */
export function homeRoute(c) {
  return {
    view: (
      <UserHomeLatest
        role={c.role}
        errand={c.errand}
        errands={c.accountErrands}
        availableErrands={
          c.role === 'pal' && c.profileDetails.available !== false
            ? availableForPal(c.accountErrands)
            : []
        }
        palAvailable={c.profileDetails.available !== false}
        onToggleAvailability={async () => {
          try {
            await c.saveAvailability(c.profileDetails.available === false);
          } catch (error) {
            c.notify(error?.message || 'Availability could not be saved.');
          }
        }}
        wallet={c.wallet}
        verification={c.palVerification}
        verificationDismissed={c.dismissedVerificationStatus === c.palVerification.status}
        onDismissVerification={() => c.setDismissedVerificationStatus(c.palVerification.status)}
        onResumeVerification={() => c.go('pal-verification')}
        onCreate={c.startErrand}
        onErrands={() => c.go('errands')}
        onTrack={() => {
          c.setFocusedErrand(null);
          c.go(c.role === 'pal' ? 'pal-active' : 'tracking');
        }}
        onNotify={() => c.go('notifications')}
        onWallet={() => c.go('profile-personal')}
        onStart={c.updateStatus}
        onComplete={c.role === 'pal' ? c.finishErrandAsPal : c.requestUserCompletion}
        onConfirmCompletion={c.confirmErrandCompletion}
        openPayments={c.openPayments}
        onPay={(errandId) => {
          c.setFocusedErrand({ id: errandId });
          c.go('payment');
        }}
        onCounterAvailable={(item) => {
          c.setFocusedErrand(item);
          c.go('counter-offer');
        }}
        onViewAvailable={(item) => {
          c.setFocusedErrand(item);
          c.go('pal-detail');
        }}
      />
    ),
  };
}
