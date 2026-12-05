import { useState, type ReactNode } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { useSession } from '../lib/session';

/** Гейт E2EE: без общей кодовой фразы пары контент не расшифровать. */
export default function UnlockGate({ children }: { children: ReactNode }) {
  const { coupleKey, couple, unlock } = useSession();
  const [phrase, setPhrase] = useState('');
  const [err, setErr] = useState('');

  if (!couple) return <View style={s.wrap}><Text style={s.t}>Сначала создайте пару.</Text></View>;
  if (coupleKey) return <>{children}</>;

  return (
    <View style={s.wrap}>
      <Text style={s.t}>🔐 Кодовая фраза пары</Text>
      <Text style={s.muted}>Оба партнёра вводят одинаковую секретную фразу. Сервер её не знает.</Text>
      <TextInput style={s.input} secureTextEntry placeholder="Секретная фраза" placeholderTextColor="#9a8" value={phrase} onChangeText={setPhrase} />
      {!!err && <Text style={{ color: '#ff6b9d' }}>{err}</Text>}
      <TouchableOpacity style={s.btn} onPress={() => unlock(phrase).catch(() => setErr('Ошибка'))}><Text style={s.btnT}>Разблокировать</Text></TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#13101c', padding: 24, justifyContent: 'center', gap: 12 },
  t: { color: '#ffa6c9', fontSize: 18 },
  muted: { color: '#ffa6c9', opacity: 0.6 },
  input: { backgroundColor: '#1d1730', color: '#fff', borderRadius: 12, padding: 12 },
  btn: { backgroundColor: '#ff6b9d', borderRadius: 12, padding: 12, alignItems: 'center' },
  btnT: { color: '#13101c', fontWeight: '700' },
});
