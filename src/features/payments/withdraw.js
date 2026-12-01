import { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Modal, TextInput, TouchableOpacity, View } from 'react-native';
import { Text } from '../../components/ThemedText';
import { RoadLoader } from '../../components/RoadLoader';
import * as Shared from '../../AppComponents';
import { colors as C } from '../../theme';
import { listBanks, resolveBankAccount, withdrawToBank } from '../../lib/api/payments';

const { Shell, Header, Button, money } = Shared;

const field = () => ({
  height: 50,
  borderRadius: 16,
  borderWidth: 1,
  borderColor: C.line,
  backgroundColor: C.white,
  paddingHorizontal: 16,
  fontSize: 15,
  color: C.ink,
  justifyContent: 'center',
});

const Label = ({ children }) => (
  <Text style={{ fontSize: 12, fontWeight: '700', color: C.muted, marginTop: 16, marginBottom: 6 }}>
    {children}
  </Text>
);

/** Pal: withdraw wallet money to a bank account (bank, account number, amount, PIN if set). */
function WithdrawScreen({ balance, pin, onBack, onDone, onSetPin }) {
  const [banks, setBanks] = useState(null);
  const [bank, setBank] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [number, setNumber] = useState('');
  const [holder, setHolder] = useState('');
  const [holderError, setHolderError] = useState('');
  const [amount, setAmount] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listBanks()
      .then(setBanks)
      .catch((error) => {
        setBanks([]);
        Alert.alert('Could not load banks', error?.message || 'Please try again.');
      });
  }, []);

  useEffect(() => {
    setHolder('');
    setHolderError('');
    if (!bank || number.length !== 10) return;
    let alive = true;
    resolveBankAccount(bank.code, number)
      .then((name) => alive && setHolder(name || ''))
      .catch(
        (error) => alive && setHolderError(error?.message || 'We could not find that account.'),
      );
    return () => {
      alive = false;
    };
  }, [bank, number]);

  const shown = useMemo(
    () => (banks || []).filter((b) => b.name.toLowerCase().includes(query.trim().toLowerCase())),
    [banks, query],
  );
  const value = Number(amount.replace(/,/g, ''));
  const ready = bank && holder && value >= 100 && value <= balance && pin && pinInput === pin;

  const submit = async () => {
    setBusy(true);
    try {
      const result = await withdrawToBank({
        amount: value,
        bankCode: bank.code,
        bankName: bank.name,
        accountNumber: number,
      });
      Alert.alert(
        result.status === 'success' ? 'Withdrawal sent' : 'Withdrawal on its way',
        result.simulated
          ? `Test mode: ${money(value)} was marked as sent to ${result.accountName || holder}. No real money moved.`
          : `${money(value)} is going to ${result.accountName || holder} (${bank.name}). We will notify you when it lands.`,
      );
      onDone();
    } catch (error) {
      Alert.alert('Withdrawal failed', error?.message || 'Please try again.');
    }
    setBusy(false);
  };

  if (!pin)
    return (
      <Shell back={onBack}>
        <Header
          eyebrow="WALLET"
          title="Set a withdrawal PIN."
          sub="Required before you can withdraw."
        />
        <Text style={{ fontSize: 14, color: C.muted, lineHeight: 21, marginBottom: 24 }}>
          Your withdrawal PIN protects your earnings. You will enter it each time you withdraw to
          your bank. It is stored only on this phone.
        </Text>
        <Button title="Set withdrawal PIN" onPress={onSetPin} />
      </Shell>
    );

  return (
    <Shell back={onBack}>
      <Header eyebrow="WALLET" title="Withdraw to bank." sub={`Available: ${money(balance)}`} />

      <Label>Bank</Label>
      <TouchableOpacity style={field()} onPress={() => setPickerOpen(true)}>
        <Text style={{ fontSize: 15, color: bank ? C.ink : C.muted }}>
          {banks === null ? 'Loading banks…' : bank?.name || 'Select your bank'}
        </Text>
      </TouchableOpacity>

      <Label>Account number</Label>
      <TextInput
        style={field()}
        value={number}
        onChangeText={(text) => setNumber(text.replace(/\D/g, '').slice(0, 10))}
        keyboardType="number-pad"
        placeholder="10-digit account number"
        placeholderTextColor={C.muted}
      />
      {holder ? (
        <Text style={{ marginTop: 8, fontSize: 13, fontWeight: '800', color: C.mint }}>
          {holder}
        </Text>
      ) : holderError ? (
        <Text style={{ marginTop: 8, fontSize: 12, color: '#EF4444' }}>{holderError}</Text>
      ) : null}

      <Label>Amount (₦)</Label>
      <TextInput
        style={field()}
        value={amount}
        onChangeText={(text) => setAmount(text.replace(/[^\d.]/g, ''))}
        keyboardType="decimal-pad"
        placeholder="Minimum ₦100"
        placeholderTextColor={C.muted}
      />
      {value > balance ? (
        <Text style={{ marginTop: 8, fontSize: 12, color: '#EF4444' }}>
          That is more than your available balance.
        </Text>
      ) : null}

      {
        <>
          <Label>Withdrawal PIN</Label>
          <TextInput
            style={field()}
            value={pinInput}
            onChangeText={setPinInput}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={8}
            placeholder="Your withdrawal PIN"
            placeholderTextColor={C.muted}
          />
        </>
      }

      <View style={{ marginTop: 28, opacity: ready ? 1 : 0.5 }}>
        <Button
          title={busy ? 'Sending…' : 'Withdraw'}
          onPress={ready && !busy ? submit : undefined}
        />
      </View>

      <Modal visible={pickerOpen} animationType="slide" onRequestClose={() => setPickerOpen(false)}>
        <View style={{ flex: 1, backgroundColor: C.canvas, paddingTop: 56, paddingHorizontal: 20 }}>
          <TextInput
            style={field()}
            value={query}
            onChangeText={setQuery}
            placeholder="Search banks"
            placeholderTextColor={C.muted}
            autoFocus
          />
          {banks === null ? <RoadLoader /> : null}
          <FlatList
            data={shown}
            keyExtractor={(item) => item.code}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <TouchableOpacity
                style={{ paddingVertical: 14, borderBottomWidth: 1, borderColor: C.line }}
                onPress={() => {
                  setBank(item);
                  setPickerOpen(false);
                  setQuery('');
                }}
              >
                <Text style={{ fontSize: 15, color: C.ink }}>{item.name}</Text>
              </TouchableOpacity>
            )}
          />
          <TouchableOpacity
            onPress={() => setPickerOpen(false)}
            style={{ padding: 18, alignItems: 'center' }}
          >
            <Text style={{ fontWeight: '800', color: C.blue }}>Close</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    </Shell>
  );
}

export { WithdrawScreen };
