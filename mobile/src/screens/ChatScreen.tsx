import { useEffect, useState } from 'react';
import { View, Text, TextInput, FlatList, TouchableOpacity, StyleSheet } from 'react-native';
import { api } from '../lib/api';
import { useSession } from '../lib/session';
import { encryptText, decryptText } from '../lib/crypto';
import UnlockGate from '../components/UnlockGate';

interface Raw { id: string; senderId: string; ciphertext: string; iv: string; createdAt: string; }
interface Msg { id: string; senderId: string; text: string; }

function ChatInner() {
  const { coupleKey, user } = useSession();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState('');

  async function load() {
    if (!coupleKey) return;
    const r = await api<{ messages: Raw[] }>('/api/messages');
    const dec = await Promise.all(r.messages.map(async (m) => ({
      id: m.id, senderId: m.senderId,
      text: await decryptText(coupleKey, m.iv, m.ciphertext).catch(() => '🔒'),
    })));
    setMessages(dec);
  }
  useEffect(() => { void load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [coupleKey]);

  async function send() {
    if (!coupleKey || !text.trim()) return;
    const enc = await encryptText(coupleKey, text.trim());
    setText('');
    await api('/api/messages', { method: 'POST', body: JSON.stringify({ ciphertext: enc.ciphertext, iv: enc.iv, kind: 'text' }) });
    void load();
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#13101c', padding: 12 }}>
      <FlatList
        inverted data={messages} keyExtractor={(m) => m.id}
        renderItem={({ item }) => {
          const mine = item.senderId === user?.id;
          return <View style={[s.bubble, mine ? s.mine : s.theirs]}><Text style={{ color: mine ? '#13101c' : '#fff' }}>{item.text}</Text></View>;
        }}
      />
      <View style={s.row}>
        <TextInput style={s.input} placeholder="Сообщение (E2EE)…" placeholderTextColor="#9a8" value={text} onChangeText={setText} />
        <TouchableOpacity style={s.send} onPress={send}><Text style={{ color: '#13101c', fontWeight: '700' }}>➤</Text></TouchableOpacity>
      </View>
    </View>
  );
}

export default function ChatScreen() { return <UnlockGate><ChatInner /></UnlockGate>; }

const s = StyleSheet.create({
  bubble: { maxWidth: '78%', borderRadius: 16, padding: 10, marginVertical: 3 },
  mine: { backgroundColor: '#ff6b9d', alignSelf: 'flex-end' },
  theirs: { backgroundColor: '#1d1730', alignSelf: 'flex-start' },
  row: { flexDirection: 'row', gap: 8, marginTop: 8 },
  input: { flex: 1, backgroundColor: '#1d1730', color: '#fff', borderRadius: 12, padding: 10 },
  send: { backgroundColor: '#ff6b9d', borderRadius: 12, paddingHorizontal: 16, justifyContent: 'center' },
});
