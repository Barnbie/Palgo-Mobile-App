import { useCallback, useEffect, useState } from 'react';
import { RoadLoader } from '../../components/RoadLoader';
import { Alert, Modal, TouchableOpacity, View } from 'react-native';
import { Text } from '../../components/ThemedText';
import * as Shared from '../../AppComponents';
import { colors as C } from '../../theme';
import { getErrandPayment, markPaymentSent } from '../../lib/api/payments';

const { Shell, Header, Button, money } = Shared;

const POLL_MS = 5000;

function Row({ label, value, bold }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderColor: C.line,
      }}
    >
      <Text style={{ fontSize: 13, color: C.muted }}>{label}</Text>
      <Text
        selectable
        style={{ fontSize: 13, fontWeight: bold ? '800' : '600', color: C.ink, flexShrink: 1 }}
      >
        {value}
      </Text>
    </View>
  );
}

/**
 * The User's payment page: what to pay, where to pay it, and "I've made payment".
 * The Pal then confirms they received it (see PalPaymentPrompt).
 */
function PaymentScreen({ errandId, onBack, onRate, onHome }) {
  const [payment, setPayment] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setPayment(await getErrandPayment(errandId, 'user'));
    } catch {
      // keep what is shown
    }
    setLoaded(true);
  }, [errandId]);

  useEffect(() => {
    if (!errandId) return undefined;
    load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [errandId, load]);

  const paid = async () => {
    setBusy(true);
    try {
      await markPaymentSent(errandId);
      await load();
    } catch (error) {
      Alert.alert('Could not update payment', error?.message || 'Please try again.');
    }
    setBusy(false);
  };

  if (!payment)
    return (
      <Shell back={onBack}>
        <Header title="Payment" />
        {loaded ? (
          <Text style={{ textAlign: 'center', color: C.muted, marginTop: 32 }}>
            No payment is due for this errand.
          </Text>
        ) : (
          <RoadLoader />
        )}
      </Shell>
    );

  const palName = payment.otherName || 'your Pal';
  const account = payment.account;
  return (
    <Shell back={onBack}>
      <Header title="Payment" sub="Your errand is complete. Pay your Pal to finish." />
      <View style={{ backgroundColor: C.paper, borderRadius: 20, padding: 18, marginBottom: 16 }}>
        <Text style={{ fontSize: 15, fontWeight: '800', color: C.ink }}>{payment.title}</Text>
        <Text style={{ fontSize: 12, color: C.muted, marginTop: 4, marginBottom: 8 }}>
          Pal: {palName}
        </Text>
        <Row label="Agreed errand fee" value={money(payment.amount)} />
        <Row label="Total to pay" value={money(payment.amount)} bold />
      </View>

      <Text style={{ fontSize: 14, fontWeight: '800', marginBottom: 8 }}>Pay by bank transfer</Text>
      <View style={{ backgroundColor: C.paper, borderRadius: 20, padding: 18, marginBottom: 18 }}>
        {account?.number ? (
          <>
            <Row label="Bank" value={account.bank || '—'} />
            <Row label="Account number" value={account.number} bold />
            <Row label="Account name" value={account.name || '—'} />
          </>
        ) : (
          <Text style={{ fontSize: 12, color: C.muted, lineHeight: 18 }}>
            The PalGo payment account will show here once payments are switched on. For now you can
            still tap “I’ve made payment” to try the flow.
          </Text>
        )}
      </View>

      {payment.status === 'awaiting_payment' && (
        <Button
          title={busy ? 'Please wait…' : 'I’ve made payment'}
          onPress={busy ? undefined : paid}
        />
      )}
      {payment.status === 'user_paid' && (
        <View style={{ backgroundColor: C.paper, borderRadius: 20, padding: 18 }}>
          <Text style={{ fontSize: 14, fontWeight: '800', color: C.ink, textAlign: 'center' }}>
            Waiting for {palName} to confirm
          </Text>
          <Text
            style={{
              fontSize: 12,
              color: C.muted,
              textAlign: 'center',
              marginTop: 8,
              lineHeight: 18,
            }}
          >
            We asked your Pal to confirm they received {money(payment.amount)}. You will be told as
            soon as they do.
          </Text>
        </View>
      )}
      {payment.status === 'confirmed' && (
        <View style={{ backgroundColor: C.paper, borderRadius: 20, padding: 18 }}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: C.mint, textAlign: 'center' }}>
            Payment confirmed ✓
          </Text>
          <Text
            style={{
              fontSize: 12,
              color: C.muted,
              textAlign: 'center',
              marginTop: 8,
              lineHeight: 18,
            }}
          >
            {palName} has received your payment. Thank you for using PalGo!
          </Text>
        </View>
      )}

      {payment.status !== 'awaiting_payment' && (
        <View style={{ marginTop: 16 }}>
          <Button title="Rate your Pal" onPress={onRate} />
        </View>
      )}
      <TouchableOpacity onPress={onHome} style={{ alignItems: 'center', padding: 16 }}>
        <Text style={{ fontSize: 13, fontWeight: '800', color: C.blue }}>
          {payment.status === 'awaiting_payment' ? 'Pay later' : 'Back to home'}
        </Text>
      </TouchableOpacity>
    </Shell>
  );
}

/** Pops up for the Pal when a User says they have paid: "Have you received it?" */
function PalPaymentPrompt({ payment, onConfirm, onNotReceived }) {
  const [snoozed, setSnoozed] = useState(null);
  const visible = !!payment && snoozed !== payment.errandId;
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => payment && setSnoozed(payment.errandId)}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.45)',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 28,
        }}
      >
        <View style={{ width: '100%', borderRadius: 24, padding: 22, backgroundColor: C.white }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: C.ink, textAlign: 'center' }}>
            Have you received your payment?
          </Text>
          <Text
            style={{
              fontSize: 13,
              color: C.muted,
              textAlign: 'center',
              lineHeight: 20,
              marginTop: 10,
            }}
          >
            {payment?.otherName || 'Your User'} says they paid {money(payment?.amount)} for “
            {payment?.title}”. Check your account before you confirm.
            {payment?.palAmount != null
              ? ` You will receive ${money(payment.palAmount)} after PalGo’s fee.`
              : ''}
          </Text>
          <View style={{ marginTop: 18 }}>
            <Button title="Yes, I received it" onPress={() => onConfirm(payment.errandId)} />
          </View>
          <TouchableOpacity
            onPress={() => onNotReceived(payment.errandId)}
            style={{ alignItems: 'center', paddingTop: 14 }}
          >
            <Text style={{ fontSize: 13, fontWeight: '800', color: C.red }}>
              No, I have not received it
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setSnoozed(payment.errandId)}
            style={{ alignItems: 'center', paddingTop: 12 }}
          >
            <Text style={{ fontSize: 13, fontWeight: '700', color: C.muted }}>Decide later</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

/**
 * What the Pal sees after marking an errand complete: where things stand (User confirming,
 * User paying, payment received) with a way back home at every step.
 */
function PalCompleteStatus({ errand, onBack, onHome, onWallet }) {
  const [payment, setPayment] = useState(null);
  useEffect(() => {
    if (!errand?.id) return undefined;
    let alive = true;
    const load = () =>
      getErrandPayment(errand.id, 'pal')
        .then((value) => alive && setPayment(value))
        .catch(() => {});
    load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [errand?.id]);

  const user = payment?.otherName || errand?.person?.name || 'the User';
  const percent = payment?.commissionRate != null ? Math.round(payment.commissionRate * 100) : 10;
  let headline = 'Errand marked complete';
  let detail = `Waiting for ${user} to confirm the errand is complete.`;
  if (payment?.status === 'awaiting_payment') {
    headline = 'Errand confirmed';
    detail = `${user} confirmed the errand. Waiting for them to pay ${money(payment.amount)}. You will receive ${money(payment.palAmount)} after PalGo’s ${percent}% fee.`;
  } else if (payment?.status === 'user_paid') {
    headline = 'Payment sent';
    detail = `${user} says they paid ${money(payment.amount)}. Check your account, then confirm in the pop-up.`;
  } else if (payment?.status === 'confirmed') {
    headline = 'Payment received';
    detail = `${money(payment.palAmount)} has been added to your wallet (${money(payment.amount)} minus PalGo’s ${percent}% fee).`;
  }
  return (
    <Shell back={onBack}>
      <View style={{ alignItems: 'center', marginTop: 52 }}>
        <Text style={{ fontSize: 21, fontWeight: '800', color: C.ink }}>{headline}</Text>
      </View>
      <View style={{ backgroundColor: C.paper, borderRadius: 18, padding: 18, marginTop: 30 }}>
        <Text style={{ fontSize: 14, fontWeight: '800', color: C.ink }}>{errand?.title}</Text>
        <Text style={{ fontSize: 13, color: C.muted, marginTop: 10, lineHeight: 20 }}>
          {detail}
        </Text>
      </View>
      <View style={{ marginTop: 28 }}>
        {payment?.status === 'confirmed' ? (
          <Button title="View my wallet" onPress={onWallet} />
        ) : null}
      </View>
      <TouchableOpacity onPress={onHome} style={{ alignItems: 'center', padding: 18 }}>
        <Text style={{ fontSize: 13, fontWeight: '800', color: C.blue }}>Back to home</Text>
      </TouchableOpacity>
    </Shell>
  );
}

export { PaymentScreen, PalPaymentPrompt, PalCompleteStatus };
