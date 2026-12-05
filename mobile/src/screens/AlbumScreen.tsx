import { useCallback, useEffect, useState } from 'react';
import { View, Text, Image, FlatList, TouchableOpacity, StyleSheet } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Buffer } from 'buffer';
import { api } from '../lib/api';
import { API_BASE } from '../config';
import { tokens } from '../lib/api';
import { useSession } from '../lib/session';
import { encryptBytes, decryptBytes } from '../lib/crypto';
import UnlockGate from '../components/UnlockGate';
import { updateWidgetPhoto } from '../widget/WidgetBridge';

interface Meta { id: string; iv: string; createdAt: string; }

function AlbumInner() {
  const { coupleKey } = useSession();
  const [photos, setPhotos] = useState<Meta[]>([]);
  const [uris, setUris] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const r = await api<{ photos: Meta[] }>('/api/photos');
    setPhotos(r.photos);
  }, []);
  useEffect(() => { void load(); }, [load]);

  // Расшифровываем каждое фото локально → data-URI для <Image>.
  useEffect(() => {
    if (!coupleKey) return;
    photos.forEach(async (p) => {
      if (uris[p.id]) return;
      const buf = await (await fetch(`${API_BASE}/api/photos/${p.id}/blob`, { headers: { Authorization: `Bearer ${tokens.access}` } })).arrayBuffer();
      const plain = await decryptBytes(coupleKey, p.iv, new Uint8Array(buf));
      const dataUri = `data:image/jpeg;base64,${Buffer.from(new Uint8Array(plain)).toString('base64')}`;
      setUris((u) => ({ ...u, [p.id]: dataUri }));
    });
  }, [photos, coupleKey]);

  async function pick() {
    if (!coupleKey) return;
    const res = await ImagePicker.launchImageLibraryAsync({ base64: true, quality: 0.7 });
    if (res.canceled || !res.assets[0]?.base64) return;
    const bytes = new Uint8Array(Buffer.from(res.assets[0].base64, 'base64'));
    const { iv, ciphertext } = await encryptBytes(coupleKey, bytes);
    const fd = new FormData();
    // NOTE: не все версии RN-сети надёжно принимают data:-URI как файл multipart.
    // Надёжный путь — записать шифротекст во временный файл через expo-file-system
    // и передать его file://-uri. Здесь оставлен компактный вариант для MVP.
    fd.append('ciphertext', { uri: `data:application/octet-stream;base64,${Buffer.from(ciphertext).toString('base64')}`, name: 'photo.enc', type: 'application/octet-stream' } as any);
    fd.append('iv', iv);
    await api('/api/photos', { method: 'POST', body: fd });
    await load();
    // Обновляем виджет: кэшируем расшифрованное превью на устройстве.
    await updateWidgetPhoto(res.assets[0].base64);
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#13101c', padding: 12 }}>
      <TouchableOpacity style={s.btn} onPress={pick}><Text style={s.btnT}>+ Добавить фото (зашифровано)</Text></TouchableOpacity>
      <FlatList
        data={photos} numColumns={2} keyExtractor={(p) => p.id} contentContainerStyle={{ gap: 8 }}
        columnWrapperStyle={{ gap: 8 }}
        renderItem={({ item }) => (
          uris[item.id]
            ? <Image source={{ uri: uris[item.id] }} style={s.img} />
            : <View style={[s.img, s.ph]}><Text style={{ color: '#ffa6c9' }}>…</Text></View>
        )}
      />
    </View>
  );
}

export default function AlbumScreen() { return <UnlockGate><AlbumInner /></UnlockGate>; }

const s = StyleSheet.create({
  btn: { backgroundColor: '#ff6b9d', borderRadius: 12, padding: 12, alignItems: 'center', marginBottom: 12 },
  btnT: { color: '#13101c', fontWeight: '700' },
  img: { flex: 1, aspectRatio: 1, borderRadius: 12, backgroundColor: '#1d1730' },
  ph: { alignItems: 'center', justifyContent: 'center' },
});
