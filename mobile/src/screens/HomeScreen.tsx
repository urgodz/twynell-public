import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { useSession } from '../lib/session';
import { api } from '../lib/api';

const EMOJIS = ['😊', '😢', '😍', '🎉', '😴', '🥰', '😘', '🤗'];

function daysTogether(start: string) {
  return Math.floor((Date.now() - new Date(start).getTime()) / 86_400_000);
}

export default function HomeScreen() {
  const { couple } = useSession();
  const [moods, setMoods] = useState<any[]>([]);

  async function load() { const r = await api<{ moods: any[] }>('/api/mood'); setMoods(r.moods); }
  useEffect(() => { void load(); }, []);

  async function setMood(emoji: string) {
    await api('/api/mood', { method: 'PUT', body: JSON.stringify({ emoji, label: '' }) });
    void load();
  }

  return (
    <ScrollView style={{ backgroundColor: '#13101c' }} contentContainerStyle={{ padding: 16, gap: 16 }}>
      <View style={s.card}>
        <Text style={s.muted}>Вместе уже</Text>
        <Text style={s.big}>{couple?.relationshipStartDate ? `${daysTogether(couple.relationshipStartDate)} дней` : 'дата не задана'}</Text>
      </View>
      <View style={s.card}>
        <Text style={s.muted}>Моё настроение</Text>
        <View style={s.row}>
          {EMOJIS.map((e) => <TouchableOpacity key={e} onPress={() => setMood(e)}><Text style={{ fontSize: 30 }}>{e}</Text></TouchableOpacity>)}
        </View>
      </View>
      <View style={s.card}>
        <Text style={s.muted}>Настроения пары</Text>
        {moods.map((m) => <Text key={m.user_id} style={{ color: '#fff', marginTop: 6 }}>{m.emoji} {m.display_name} {m.label ? `— ${m.label}` : ''}</Text>)}
      </View>
      {couple?.inviteCode && !couple?.partner && (
        <View style={s.card}><Text style={s.muted}>Код приглашения партнёра</Text><Text style={s.invite}>{couple.inviteCode}</Text></View>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#1d1730', borderRadius: 16, padding: 16 },
  muted: { color: '#ffa6c9', opacity: 0.7 },
  big: { color: '#ff6b9d', fontSize: 28, marginTop: 4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 },
  invite: { color: '#b388ff', fontSize: 22, marginTop: 4 },
});
