import { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import {
  RTCPeerConnection,
  RTCSessionDescription,
  RTCIceCandidate,
  RTCView,
  registerGlobals,
} from 'react-native-webrtc';
import { useSession } from '../lib/session';
import { Signaling } from '../lib/signaling';
import { tokens } from '../lib/api';
import { api } from '../lib/api';

registerGlobals();

interface Friend { id: string; display_name: string; }

/**
 * Мобильный ЗРИТЕЛЬ совместного просмотра (P2P-mesh, гость).
 * Доступ: дружба + код + подтверждение хоста. Хостинг файла с телефона — TODO
 * (на MVP хост — это веб/десктоп). Транспорт relay-by-default: реальный IP
 * устройства скрыт за TURN-сервером.
 */
export default function WatchScreen() {
  const { user } = useSession();
  const [phase, setPhase] = useState<'pick' | 'pending' | 'watching' | 'denied' | 'error'>('pick');
  const [friends, setFriends] = useState<Friend[]>([]);
  const [host, setHost] = useState('');
  const [code, setCode] = useState('');
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const sigRef = useRef<Signaling | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const iceRef = useRef<any>(null);

  useEffect(() => {
    api<{ friends: Friend[] }>('/api/friends').then((r) => setFriends(r.friends)).catch(() => undefined);
    return () => { pcRef.current?.close(); sigRef.current?.close(); };
  }, []);

  async function join() {
    if (!host || code.length < 4 || !tokens.access) { setStatus('Выберите друга и код (4–6 цифр).'); return; }
    const sig = new Signaling();
    sigRef.current = sig;
    try {
      await sig.connect(tokens.access);

      sig.on('joinApproved', (d: any) => { iceRef.current = d.iceConfig; setPhase('watching'); setStatus('Подключение к хосту…'); });
      sig.on('joinDenied', () => { setPhase('denied'); setStatus('Хост отклонил вход.'); });
      sig.on('roomClosed', () => { setStatus('Хост закрыл комнату.'); setStreamUrl(null); });
      sig.on('signal', (d: any) => { void onSignal(d.from, d.payload); });

      const res = await sig.request('requestJoin', {
        hostUserId: host, code, displayName: user?.displayName ?? 'friend',
      });
      if (res.status === 'pending') { setPhase('pending'); setStatus('Ожидаем подтверждения хоста…'); }
    } catch (e) { setPhase('error'); setStatus('Ошибка: ' + (e as Error).message); }
  }

  // Гость принимает offer хоста и отвечает (mesh).
  async function onSignal(from: string, payload: any) {
    const sig = sigRef.current!;
    if (payload.kind === 'offer') {
      const pc = new RTCPeerConnection(iceRef.current ?? { iceServers: [] });
      pcRef.current = pc;
      // @ts-expect-error — событийный API react-native-webrtc
      pc.addEventListener('track', (e: any) => { if (e.streams?.[0]) { setStreamUrl(e.streams[0].toURL()); setStatus(''); } });
      // @ts-expect-error
      pc.addEventListener('icecandidate', (e: any) => {
        if (e.candidate) sig.send('signal', { to: from, payload: { kind: 'candidate', candidate: e.candidate } });
      });
      await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      sig.send('signal', { to: from, payload: { kind: 'answer', sdp: pc.localDescription } });
    } else if (payload.kind === 'candidate' && pcRef.current) {
      await pcRef.current.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch(() => undefined);
    }
  }

  if (phase === 'watching' && streamUrl) {
    return <View style={s.black}><RTCView streamURL={streamUrl} style={s.video} objectFit="contain" /></View>;
  }

  return (
    <ScrollView style={{ backgroundColor: '#13101c' }} contentContainerStyle={{ padding: 16, gap: 12 }}>
      <View style={s.card}>
        <Text style={s.title}>Войти к другу</Text>
        <Text style={s.muted}>Нужно быть в друзьях у хоста, знать код и получить подтверждение входа.</Text>
        <Text style={s.muted}>К кому подключиться:</Text>
        {friends.length === 0 && <Text style={s.muted}>Нет друзей. Добавьте их в приложении.</Text>}
        {friends.map((f) => (
          <TouchableOpacity key={f.id} onPress={() => setHost(f.id)}
            style={[s.friend, host === f.id && s.friendActive]}>
            <Text style={{ color: '#fff' }}>💞 {f.display_name}</Text>
          </TouchableOpacity>
        ))}
        <TextInput style={s.input} keyboardType="number-pad" maxLength={6} placeholder="Код (4–6 цифр)"
          placeholderTextColor="#9a8" value={code} onChangeText={(t) => setCode(t.replace(/\D/g, ''))} />
        <TouchableOpacity style={s.btn} onPress={join}><Text style={s.btnT}>Войти</Text></TouchableOpacity>
        {!!status && <Text style={s.muted}>{status}</Text>}
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  black: { flex: 1, backgroundColor: '#000' },
  video: { flex: 1, backgroundColor: '#000' },
  card: { backgroundColor: '#1d1730', borderRadius: 16, padding: 16, gap: 10 },
  title: { color: '#ff6b9d', fontSize: 20 },
  muted: { color: '#ffa6c9', opacity: 0.7 },
  friend: { padding: 10, borderRadius: 10, backgroundColor: '#13101c' },
  friendActive: { borderWidth: 1, borderColor: '#ff6b9d' },
  input: { backgroundColor: '#13101c', color: '#fff', borderRadius: 12, padding: 12 },
  btn: { backgroundColor: '#ff6b9d', borderRadius: 12, padding: 12, alignItems: 'center' },
  btnT: { color: '#13101c', fontWeight: '700' },
});
