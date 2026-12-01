import { useCallback, useEffect, useState } from 'react';
import { RoadLoader } from '../../components/RoadLoader';
import { Alert, Modal, Share, TouchableOpacity, View } from 'react-native';
import Svg, { Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Text } from '../../components/ThemedText';
import * as Shared from '../../AppComponents';
import { colors as C } from '../../theme';
import {
  createPaymentAccount,
  getErrandPayment,
  simulatePayment,
  verifyPayment,
} from '../../lib/api/payments';

const { Shell, Button, money } = Shared;

const POLL_MS = 5000;
const GREEN = '#10B981';

/** The glossy green tick badge used on the payment screens (drawn in code to match the design). */
function PaymentCheck({ size = 110 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 140 140">
      <Defs>
        <LinearGradient id="pgBody" x1="0.1" y1="0" x2="0.9" y2="1">
          <Stop offset="0" stopColor="#4ADE9F" />
          <Stop offset="0.55" stopColor="#10B981" />
          <Stop offset="1" stopColor="#047857" />
        </LinearGradient>
        <LinearGradient id="pgShine" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.55" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </LinearGradient>
        <LinearGradient id="pgTick" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" />
          <Stop offset="1" stopColor="#D1FAE5" />
        </LinearGradient>
      </Defs>
      <G rotation="-8" origin="70, 70">
        <Rect x="22" y="26" width="100" height="100" rx="42" fill="#064E3B" opacity="0.28" />
        <Rect x="18" y="16" width="104" height="104" rx="44" fill="url(#pgBody)" />
        <Rect x="26" y="20" width="88" height="46" rx="34" fill="url(#pgShine)" />
        <Path
          d="M44 73 L62 91 L100 48"
          stroke="#065F46"
          strokeOpacity="0.35"
          strokeWidth="17"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
          transform="translate(2 4)"
        />
        <Path
          d="M44 73 L62 91 L100 48"
          stroke="url(#pgTick)"
          strokeWidth="16"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </G>
    </Svg>
  );
}

const Title = ({ children }) => (
  <Text style={{ fontSize: 16, fontWeight: '700', color: C.ink, textAlign: 'center' }}>
    {children}
  </Text>
);

function InfoCard({ children }) {
  return (
    <View
      style={{
        backgroundColor: C.white,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: C.blue,
        paddingVertical: 22,
        paddingHorizontal: 26,
        gap: 14,
      }}
    >
      {children}
    </View>
  );
}

const Line = ({ children, bold }) => (
  <Text selectable style={{ fontSize: 15, color: C.ink, fontWeight: bold ? '800' : '400' }}>
    {children}
  </Text>
);

const GreenLink = ({ title, onPress }) => (
  <TouchableOpacity onPress={onPress} style={{ alignItems: 'center', padding: 14 }}>
    <Text
      style={{ fontSize: 15, fontWeight: '800', color: GREEN, textDecorationLine: 'underline' }}
    >
      {title}
    </Text>
  </TouchableOpacity>
);

function SmallButton({ title, color, onPress, disabled }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      style={{
        flex: 1,
        height: 36,
        borderRadius: 18,
        backgroundColor: color,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.6 : 1,
      }}
    >
      <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }}>{title}</Text>
    </TouchableOpacity>
  );
}

const timeLeft = (iso) => {
  const ms = new Date(iso).getTime() - Date.now();
  if (!(ms > 0)) return 'expired';
  return `${Math.ceil(ms / 60000)} min left`;
};

/**
 * The User's "Make Payment" page. PalGo issues a bank account just for this errand; when the
 * transfer lands the payment is confirmed automatically and the Pal is paid (minus PalGo's fee).
 */
function PaymentScreen({ errandId, onBack, onRate, onHome, onReport }) {
  const [payment, setPayment] = useState(null);
  const [account, setAccount] = useState(null);
  const [expires, setExpires] = useState(null);
  const [accountError, setAccountError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pendingSeen, setPendingSeen] = useState(false);

  const load = useCallback(async () => {
    try {
      setPayment(await getErrandPayment(errandId, 'user'));
    } catch {
      // keep what is shown
    }
    setLoaded(true);
  }, [errandId]);

  const issueAccount = useCallback(async () => {
    setAccountError('');
    try {
      const result = await createPaymentAccount(errandId);
      if (result.account) {
        setAccount(result.account);
        setExpires(result.expiresAt);
      }
    } catch (error) {
      setAccountError(error?.message || 'Could not get a payment account.');
    }
  }, [errandId]);

  useEffect(() => {
    if (!errandId) return undefined;
    load();
    issueAccount();
    const timer = setInterval(() => {
      load();
      verifyPayment(errandId).catch(() => {});
    }, POLL_MS * 2);
    const fast = setInterval(load, POLL_MS);
    return () => {
      clearInterval(timer);
      clearInterval(fast);
    };
  }, [errandId, load, issueAccount]);

  const check = async (simulate) => {
    setBusy(true);
    try {
      const result = await (simulate ? simulatePayment(errandId) : verifyPayment(errandId));
      await load();
      if (result.status !== 'confirmed')
        Alert.alert(
          'Not received yet',
          'We have not seen your transfer yet. It can take a minute after you send it — we will update this page automatically.',
        );
    } catch (error) {
      Alert.alert('Could not check payment', error?.message || 'Please try again.');
    }
    setBusy(false);
  };

  if (!payment)
    return (
      <Shell back={onBack}>
        <View style={{ alignItems: 'center', marginTop: 20 }}>
          <Title>Make Payment</Title>
        </View>
        {loaded ? (
          <Text style={{ textAlign: 'center', color: C.muted, marginTop: 32 }}>
            No payment is due for this errand.
          </Text>
        ) : (
          <RoadLoader />
        )}
      </Shell>
    );

  const overdue =
    payment.status === 'awaiting_payment' &&
    payment.createdAt &&
    Date.now() - new Date(payment.createdAt).getTime() >= 30 * 60 * 1000;
  const palName = payment.otherName || 'your Pal';
  const shown = account || (payment.provider === 'paystack' ? payment.account : null);
  const done = payment.status === 'confirmed';
  const waitingManual = payment.status === 'user_paid';
  const shareDetails = () =>
    Share.share({
      message: `Pay ${money(payment.amount)} to ${shown?.name}\n${shown?.bank}\nAccount: ${shown?.number}`,
    }).catch(() => {});

  return (
    <Shell back={onBack}>
      <Modal visible={Boolean(overdue) && !pendingSeen} transparent animationType="fade">
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.5)',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
          }}
        >
          <View
            style={{
              width: '100%',
              backgroundColor: C.white,
              borderRadius: 24,
              borderWidth: 1,
              borderColor: C.blue,
              padding: 24,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: '700', color: C.ink, textAlign: 'center' }}>
              ⏰ Payment Pending
            </Text>
            <Text style={{ fontSize: 15, color: C.ink, marginTop: 22, lineHeight: 24 }}>
              It's been 30 minutes since errand completion.
            </Text>
            <Text style={{ fontSize: 15, color: C.ink, marginTop: 14, lineHeight: 24 }}>
              If you paid outside the app, this violates our terms of service.
            </Text>
            <Text style={{ fontSize: 15, color: C.ink, marginTop: 18 }}>
              ⚠️ Your account may be suspended.
            </Text>
            <View style={{ marginTop: 24 }}>
              <Button
                title="I Paid Through App"
                onPress={() => {
                  setPendingSeen(true);
                  check(false);
                }}
              />
            </View>
            <TouchableOpacity
              onPress={() => {
                setPendingSeen(true);
                onReport?.();
              }}
              style={{ alignItems: 'center', padding: 14 }}
            >
              <Text style={{ fontSize: 13, color: '#EF4444', textDecorationLine: 'underline' }}>
                Report Issue
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setPendingSeen(true)} style={{ alignItems: 'center' }}>
              <Text style={{ fontSize: 12, color: C.muted }}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <View style={{ alignItems: 'center', marginTop: 14 }}>
        <Title>{done ? 'Payment Confirmed' : 'Make Payment'}</Title>
        <View style={{ marginVertical: 18 }}>
          <PaymentCheck />
        </View>
        <Line>Errand: {payment.title}</Line>
        <View style={{ height: 12 }} />
        <Line>Payment Amount: {money(payment.amount)}</Line>
      </View>

      {done ? (
        <View style={{ marginTop: 30 }}>
          <Text style={{ textAlign: 'center', color: C.muted, fontSize: 13, lineHeight: 20 }}>
            {palName} has received your payment. Thank you for using PalGo!
          </Text>
          <View style={{ marginTop: 22 }}>
            <Button title="Rate your Pal" onPress={onRate} />
          </View>
          <GreenLink title="Back to home" onPress={onHome} />
        </View>
      ) : (
        <>
          <View style={{ alignItems: 'center', marginTop: 26, marginBottom: 12 }}>
            <Line>Pay to this Account:</Line>
          </View>
          <InfoCard>
            {shown?.number ? (
              <>
                <Line>Bank: {shown.bank}</Line>
                <Line>Account No: {shown.number}</Line>
                <Line>Name: {shown.name}</Line>
                <View style={{ flexDirection: 'row', gap: 16, marginTop: 6 }}>
                  <SmallButton
                    title="Copy"
                    color={GREEN}
                    onPress={() => Share.share({ message: String(shown.number) }).catch(() => {})}
                  />
                  <SmallButton title="Share" color={C.blue} onPress={shareDetails} />
                </View>
                {expires ? (
                  <Text style={{ fontSize: 11, color: C.muted }}>
                    This account is only for this payment · {timeLeft(expires)}
                  </Text>
                ) : null}
              </>
            ) : accountError ? (
              <>
                <Text style={{ fontSize: 13, color: C.muted, lineHeight: 19 }}>{accountError}</Text>
                <SmallButton title="Try again" color={C.blue} onPress={issueAccount} />
              </>
            ) : (
              <RoadLoader label="Getting your account" style={{ marginTop: 0 }} />
            )}
          </InfoCard>

          <Text style={{ fontSize: 13, color: C.ink, marginTop: 14, textAlign: 'center' }}>
            ⚠️ Pay the exact amount. We confirm your transfer automatically.
          </Text>

          <View style={{ marginTop: 22 }}>
            <Button
              title={
                busy
                  ? 'Checking…'
                  : waitingManual
                    ? 'Waiting for confirmation…'
                    : 'I have made payments'
              }
              onPress={busy ? undefined : () => check(false)}
            />
          </View>
          {__DEV__ && shown?.number ? (
            <TouchableOpacity
              onPress={busy ? undefined : () => check(true)}
              style={{ alignItems: 'center', padding: 14 }}
            >
              <Text style={{ fontSize: 12, color: C.muted }}>Simulate payment (test mode)</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity onPress={onHome} style={{ alignItems: 'center', padding: 10 }}>
            <Text style={{ fontSize: 13, fontWeight: '800', color: C.blue }}>Pay later</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onReport} style={{ alignItems: 'center', padding: 10 }}>
            <Text style={{ fontSize: 13, color: '#EF4444', textDecorationLine: 'underline' }}>
              Report Issue
            </Text>
          </TouchableOpacity>
        </>
      )}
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
 * What the Pal sees after marking an errand complete: the same two screens as the design —
 * "Errand Complete" while waiting for the User to pay, then "Payment Received!" with the split.
 */
function PalCompleteStatus({
  errand,
  balance,
  onBack,
  onHome,
  onWallet,
  onWithdraw,
  onFindErrands,
  onRate,
}) {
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

  if (payment?.status === 'confirmed')
    return (
      <Shell back={onBack}>
        <View style={{ alignItems: 'center', marginTop: 70 }}>
          <PaymentCheck />
          <View style={{ height: 16 }} />
          <Title>Payment Received!</Title>
        </View>
        <View style={{ marginTop: 34 }}>
          <InfoCard>
            <Line>Customer paid: {money(payment.amount)}</Line>
            <Line>
              Service Fee: <Text style={{ fontWeight: '800' }}>-{money(payment.commission)}</Text>
            </Line>
            <View style={{ height: 4 }} />
            <Line>
              Added to wallet: <Text style={{ fontWeight: '800' }}>{money(payment.palAmount)}</Text>
            </Line>
            <Line>
              Current balance: <Text style={{ fontWeight: '800' }}>{money(balance)}</Text>
            </Line>
          </InfoCard>
        </View>
        <GreenLink title="Rate customer" onPress={onRate} />
        <View style={{ flexDirection: 'row', gap: 16, marginTop: 24 }}>
          <SmallButton title="Withdraw to Bank" color="#8FB0FF" onPress={onWithdraw} />
          <SmallButton title="Find more Errands" color={C.blue} onPress={onFindErrands} />
        </View>
        <View style={{ marginTop: 40 }}>
          <GreenLink title="View Earnings" onPress={onWallet} />
        </View>
      </Shell>
    );

  const detail =
    payment?.status === 'awaiting_payment'
      ? 'Payment details shared with customer.'
      : payment?.status === 'user_paid'
        ? `${user} says they paid. We are confirming it.`
        : `Waiting for ${user} to confirm the errand is complete.`;
  return (
    <Shell back={onBack}>
      <View style={{ alignItems: 'center', marginTop: 20 }}>
        <Title>Errand Complete !</Title>
        <View style={{ marginVertical: 20 }}>
          <PaymentCheck />
        </View>
      </View>
      <InfoCard>
        <Line>Errand: {errand?.title}</Line>
        <Line>Customer: {user}</Line>
        <Line>Payment Amount: {money(payment?.amount ?? errand?.fee)}</Line>
      </InfoCard>
      <View style={{ alignItems: 'center', marginTop: 28 }}>
        <Line>{detail}</Line>
      </View>
      <View style={{ alignItems: 'center', marginTop: 90 }}>
        <Line>Waiting for payment...</Line>
      </View>
      <TouchableOpacity onPress={onHome} style={{ alignItems: 'center', padding: 24 }}>
        <Text style={{ fontSize: 13, fontWeight: '800', color: C.blue }}>Back to home</Text>
      </TouchableOpacity>
    </Shell>
  );
}

export { PaymentScreen, PalPaymentPrompt, PalCompleteStatus };
