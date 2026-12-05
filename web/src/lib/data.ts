import { supabase } from './supabase';

async function uid(): Promise<string> {
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error('not authenticated');
  return data.user.id;
}

// ── Настроение ────────────────────────────────────────────────────────────────
export interface MoodEntry { user_id: string; display_name: string; emoji: string; label: string | null; }

export async function setMood(emoji: string, label: string): Promise<void> {
  const id = await uid();
  const { error } = await supabase.from('moods').upsert({ user_id: id, emoji, label, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

export async function getCoupleMoods(coupleId: string): Promise<MoodEntry[]> {
  const { data: people } = await supabase.from('profiles').select('id,display_name').eq('couple_id', coupleId);
  if (!people?.length) return [];
  const ids = people.map((p) => p.id);
  const { data: moods } = await supabase.from('moods').select('user_id,emoji,label').in('user_id', ids);
  return (moods ?? []).map((m) => ({
    user_id: m.user_id,
    display_name: people.find((p) => p.id === m.user_id)?.display_name ?? '',
    emoji: m.emoji, label: m.label,
  }));
}

// ── Трекер отношений ───────────────────────────────────────────────────────────
export async function setRelationshipDate(coupleId: string, startDate: string): Promise<void> {
  const { error } = await supabase.from('couples').update({ relationship_start_date: startDate }).eq('id', coupleId);
  if (error) throw new Error(error.message);
}

// ── Друзья (по логину; email нигде не показываем) ────────────────────────────
export interface FriendInfo { id: string; display_name: string; login: string; }
export interface FriendReq { id: string; display_name: string; login: string; }

export async function getFriendsData() {
  const me = await uid();
  const { data: rows } = await supabase
    .from('friendships').select('id,requester_id,addressee_id,status');
  const list = rows ?? [];
  const otherIds = new Set<string>();
  for (const r of list) otherIds.add(r.requester_id === me ? r.addressee_id : r.requester_id);
  const ids = [...otherIds];
  const profiles = ids.length
    ? (await supabase.from('profiles').select('id,display_name,username').in('id', ids)).data ?? []
    : [];
  const pmap = new Map(profiles.map((p) => [p.id, p]));
  const loginOf = (p: any) => p.username ?? p.display_name;

  const friends: FriendInfo[] = [];
  const incoming: FriendReq[] = [];
  const outgoing: FriendReq[] = [];
  for (const r of list) {
    const otherId = r.requester_id === me ? r.addressee_id : r.requester_id;
    const p = pmap.get(otherId);
    if (!p) continue;
    if (r.status === 'accepted') friends.push({ id: p.id, display_name: p.display_name, login: loginOf(p) });
    else if (r.addressee_id === me) incoming.push({ id: r.id, display_name: p.display_name, login: loginOf(p) });
    else outgoing.push({ id: r.id, display_name: p.display_name, login: loginOf(p) });
  }
  return { friends, incoming, outgoing };
}

export async function requestFriend(login: string): Promise<'accepted' | 'pending'> {
  const me = await uid();
  const { data: otherId } = await supabase.rpc('find_user_by_login', { p_login: login.trim() });
  if (!otherId) throw new Error('user not found');
  if (otherId === me) throw new Error('cannot friend yourself');

  // Встречная заявка → принимаем.
  const { data: reverse } = await supabase.from('friendships')
    .select('id').eq('requester_id', otherId).eq('addressee_id', me).eq('status', 'pending').maybeSingle();
  if (reverse) {
    await supabase.from('friendships').update({ status: 'accepted' }).eq('id', reverse.id);
    return 'accepted';
  }
  const { error } = await supabase.from('friendships')
    .insert({ requester_id: me, addressee_id: otherId, status: 'pending' });
  if (error && !error.message.includes('duplicate')) throw new Error(error.message);
  return 'pending';
}

export async function respondFriend(requestId: string, accept: boolean): Promise<void> {
  if (accept) await supabase.from('friendships').update({ status: 'accepted' }).eq('id', requestId);
  else await supabase.from('friendships').delete().eq('id', requestId);
}

export interface FriendNotif {
  id: string; kind: 'incoming' | 'outgoing' | 'accepted';
  other_id: string; other_login: string | null; other_display_name: string;
  created_at: string;
}
export async function listMyFriendRequests(): Promise<FriendNotif[]> {
  const { data } = await supabase.rpc('list_my_friend_requests');
  return (data as FriendNotif[]) ?? [];
}

// ── Фото (Storage = шифротекст) ──────────────────────────────────────────────────
export interface PhotoMeta { id: string; iv: string; caption_cipher: string | null; created_at: string; object_path: string; }

export async function listPhotos(coupleId: string): Promise<PhotoMeta[]> {
  const { data } = await supabase.from('photos')
    .select('id,iv,caption_cipher,created_at,object_path').eq('couple_id', coupleId)
    .order('created_at', { ascending: false }).limit(200);
  return data ?? [];
}

export async function uploadPhoto(coupleId: string, ciphertext: Uint8Array<ArrayBuffer>, iv: string, captionCipher: string | null): Promise<void> {
  const me = await uid();
  const path = `${coupleId}/${crypto.randomUUID()}`;
  const { error: upErr } = await supabase.storage.from('photos')
    .upload(path, new Blob([ciphertext]), { contentType: 'application/octet-stream' });
  if (upErr) throw new Error(upErr.message);
  const { error } = await supabase.from('photos')
    .insert({ couple_id: coupleId, uploader_id: me, object_path: path, iv, caption_cipher: captionCipher });
  if (error) throw new Error(error.message);
}

export async function downloadPhoto(objectPath: string): Promise<ArrayBuffer> {
  const { data, error } = await supabase.storage.from('photos').download(objectPath);
  if (error || !data) throw new Error(error?.message ?? 'download failed');
  return data.arrayBuffer();
}

export async function deletePhoto(id: string, objectPath: string): Promise<void> {
  await supabase.storage.from('photos').remove([objectPath]);
  await supabase.from('photos').delete().eq('id', id);
}

// ── Фото второй половинки (кружки-стикеры на главной) ─────────────────────────
// Хранятся в том же приватном бакете под `<coupleId>/partner/…` (это аватарки, не E2EE).
export async function uploadPartnerPhoto(coupleId: string, file: File): Promise<void> {
  const path = `${coupleId}/partner/${crypto.randomUUID()}`;
  const { error } = await supabase.storage.from('photos').upload(path, file, { contentType: file.type });
  if (error) throw new Error(error.message);
}

export async function listPartnerPhotos(coupleId: string): Promise<string[]> {
  const { data } = await supabase.storage.from('photos').list(`${coupleId}/partner`, { limit: 20 });
  const urls: string[] = [];
  for (const f of data ?? []) {
    const { data: blob } = await supabase.storage.from('photos').download(`${coupleId}/partner/${f.name}`);
    if (blob) urls.push(URL.createObjectURL(blob));
  }
  return urls;
}

// ── Аватары профиля (публичный бакет 'avatars') ──────────────────────────────
export async function uploadAvatar(file: File): Promise<string> {
  const id = await uid();
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
  const path = `${id}/avatar.${ext}`;
  const { error } = await supabase.storage.from('avatars').upload(path, file, { upsert: true, contentType: file.type });
  if (error) throw new Error(error.message);
  await supabase.from('profiles').update({ avatar_path: path }).eq('id', id);
  return path;
}

export function avatarUrl(path?: string | null): string | null {
  if (!path) return null;
  // ?t=… — сбрасываем кэш после замены аватара
  return supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl + '?t=' + Date.now();
}

// ── Профили пользователей (описание + соцсети) ───────────────────────────────
export interface PublicProfile {
  id: string;
  username: string | null;
  display_name: string;
  name_emoji: string | null;
  name_color: string | null;
  avatar_path: string | null;
  bio: string | null;
  socials: Record<string, string>;
  role: string;
  inviter_username: string | null;
  inviter_display_name: string | null;
}

/** Публичный профиль любого пользователя по логину (email не отдаётся). */
export async function getPublicProfile(login: string): Promise<PublicProfile | null> {
  const { data, error } = await supabase.rpc('get_public_profile', { p_login: login.trim() });
  if (error) throw new Error(error.message);
  const row = (data as any[])?.[0];
  if (!row) return null;
  return { ...row, socials: (row.socials as Record<string, string>) ?? {} };
}

/** Обновить свой профиль (описание / соцсети / отображаемое имя). */
export async function updateMyProfile(p: { bio?: string; socials?: Record<string, string>; display_name?: string }): Promise<void> {
  const { error } = await supabase.rpc('update_my_profile', {
    p_bio: p.bio ?? null,
    p_socials: p.socials ?? null,
    p_display_name: p.display_name ?? null,
  });
  if (error) throw new Error(error.message);
}

// ── Виш-лист пары (с карточками товаров) ──────────────────────────────────────
export interface WishItem {
  id: string; author_id: string; text: string; done: boolean; created_at: string;
  url?: string | null; title?: string | null; image_url?: string | null; price?: string | null;
}
export interface WishExtra { url?: string | null; title?: string | null; image_url?: string | null; price?: string | null; }

export async function listWishes(coupleId: string): Promise<WishItem[]> {
  const { data } = await supabase.from('wishlist')
    .select('id,author_id,text,done,created_at,url,title,image_url,price')
    .eq('couple_id', coupleId).order('created_at', { ascending: false });
  return data ?? [];
}
export async function addWish(coupleId: string, text: string, extra: WishExtra = {}): Promise<void> {
  const me = await uid();
  const { error } = await supabase.from('wishlist').insert({
    couple_id: coupleId, author_id: me, text,
    url: extra.url ?? null, title: extra.title ?? null, image_url: extra.image_url ?? null, price: extra.price ?? null,
  });
  if (error) throw new Error(error.message);
}
export async function toggleWish(id: string, done: boolean): Promise<void> {
  await supabase.from('wishlist').update({ done }).eq('id', id);
}
export async function removeWish(id: string): Promise<void> {
  await supabase.from('wishlist').delete().eq('id', id);
}

// ── Важные даты ───────────────────────────────────────────────────────────────
export interface CoupleDate { id: string; title: string; the_date: string; recurring: boolean; }
export async function listDates(coupleId: string): Promise<CoupleDate[]> {
  const { data } = await supabase.from('couple_dates').select('id,title,the_date,recurring').eq('couple_id', coupleId).order('the_date');
  return data ?? [];
}
export async function addDate(coupleId: string, title: string, the_date: string, recurring: boolean): Promise<void> {
  const { error } = await supabase.from('couple_dates').insert({ couple_id: coupleId, title, the_date, recurring });
  if (error) throw new Error(error.message);
}
export async function removeDate(id: string): Promise<void> { await supabase.from('couple_dates').delete().eq('id', id); }

// ── Любовные записки ──────────────────────────────────────────────────────────
export interface Note { id: string; author_id: string; text: string; created_at: string; }
export async function listNotes(coupleId: string): Promise<Note[]> {
  const { data } = await supabase.from('love_notes').select('id,author_id,text,created_at').eq('couple_id', coupleId).order('created_at', { ascending: false }).limit(50);
  return data ?? [];
}
export async function addNote(coupleId: string, text: string): Promise<void> {
  const me = await uid();
  const { error } = await supabase.from('love_notes').insert({ couple_id: coupleId, author_id: me, text });
  if (error) throw new Error(error.message);
}
export async function removeNote(id: string): Promise<void> { await supabase.from('love_notes').delete().eq('id', id); }

// ── Банка воспоминаний ────────────────────────────────────────────────────────
export interface Memory { id: string; author_id: string; text: string; created_at: string; }
export async function listMemories(coupleId: string): Promise<Memory[]> {
  const { data } = await supabase.from('memories').select('id,author_id,text,created_at').eq('couple_id', coupleId).order('created_at', { ascending: false });
  return data ?? [];
}
export async function addMemory(coupleId: string, text: string): Promise<void> {
  const me = await uid();
  const { error } = await supabase.from('memories').insert({ couple_id: coupleId, author_id: me, text });
  if (error) throw new Error(error.message);
}

// ── Бакет-лист совместных дел ─────────────────────────────────────────────────
export interface BucketItem { id: string; author_id: string; text: string; done: boolean; }
export async function listBucket(coupleId: string): Promise<BucketItem[]> {
  const { data } = await supabase.from('bucket_list').select('id,author_id,text,done').eq('couple_id', coupleId).order('created_at', { ascending: false });
  return data ?? [];
}
export async function addBucket(coupleId: string, text: string): Promise<void> {
  const me = await uid();
  const { error } = await supabase.from('bucket_list').insert({ couple_id: coupleId, author_id: me, text });
  if (error) throw new Error(error.message);
}
export async function toggleBucket(id: string, done: boolean): Promise<void> { await supabase.from('bucket_list').update({ done }).eq('id', id); }
export async function removeBucket(id: string): Promise<void> { await supabase.from('bucket_list').delete().eq('id', id); }

// ── Вопрос дня ────────────────────────────────────────────────────────────────
export interface DailyAnswer { user_id: string; answer: string; }
export async function getDailyAnswers(coupleId: string, qkey: string): Promise<DailyAnswer[]> {
  const { data } = await supabase.from('daily_answers').select('user_id,answer').eq('couple_id', coupleId).eq('qkey', qkey);
  return data ?? [];
}
export async function setDailyAnswer(coupleId: string, qkey: string, answer: string): Promise<void> {
  const me = await uid();
  const { error } = await supabase.from('daily_answers').upsert({ couple_id: coupleId, user_id: me, qkey, answer }, { onConflict: 'couple_id,qkey,user_id' });
  if (error) throw new Error(error.message);
}

// ── Мессенджер (E2EE) ─────────────────────────────────────────────────────────
export interface MessageRow { id: string; sender_id: string; ciphertext: string; iv: string; kind: string; created_at: string; }

export async function listMessages(coupleId: string): Promise<MessageRow[]> {
  const { data } = await supabase.from('messages')
    .select('id,sender_id,ciphertext,iv,kind,created_at').eq('couple_id', coupleId)
    .order('created_at', { ascending: false }).limit(50);
  return (data ?? []).reverse();
}

export async function sendMessage(coupleId: string, ciphertext: string, iv: string, kind = 'text'): Promise<void> {
  const me = await uid();
  const { error } = await supabase.from('messages')
    .insert({ couple_id: coupleId, sender_id: me, ciphertext, iv, kind });
  if (error) throw new Error(error.message);
}

/**
 * Перешифровать все сообщения пары со старого ключа на новый (смена секретной фразы).
 * Возвращает число перешифрованных сообщений.
 */
export async function reencryptCoupleMessages(coupleId: string, oldKey: CryptoKey, newKey: CryptoKey): Promise<number> {
  const { decryptText, encryptText } = await import('./crypto');
  const { data } = await supabase.from('messages').select('id,ciphertext,iv').eq('couple_id', coupleId);
  let ok = 0;
  for (const m of data ?? []) {
    try {
      const plain = await decryptText(oldKey, m.iv, m.ciphertext);
      const enc = await encryptText(newKey, plain);
      const { error } = await supabase.from('messages').update({ ciphertext: enc.ciphertext, iv: enc.iv }).eq('id', m.id);
      if (!error) ok++;
    } catch { /* нерасшифровываемое старым ключом — пропускаем */ }
  }
  return ok;
}

// ── Беседы (групповые чаты, НЕ E2EE) ─────────────────────────────────────────
export interface ConversationInfo { id: string; title: string; member_count: number; last_text: string | null; last_at: string | null; }
export interface ConvInvite { conversation_id: string; title: string; inviter_name: string | null; created_at: string; }
export interface ConvMsg {
  id: string; sender_id: string; display_name: string; avatar_path: string | null; name_color: string | null; role: string;
  text: string; reply_to: string | null; reply_text: string | null; reply_name: string | null; highlight: string | null; created_at: string;
  kind?: string; media_url?: string | null;
}

// Загрузка медиа чата (фото/голосовое) в ПРИВАТНЫЙ бакет chat-media → возвращает ПУТЬ.
export async function uploadChatMedia(file: Blob, ext: string): Promise<string> {
  const id = await uid();
  const path = `${id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from('chat-media').upload(path, file, { contentType: file.type || undefined });
  if (error) throw new Error(error.message);
  return path; // храним путь, не публичный URL — доступ только по подписанной ссылке
}

// Подписанная временная ссылка на медиа (приватный бакет). Принимает путь или старый URL.
export async function signedChatMedia(pathOrUrl: string): Promise<string | null> {
  let path = pathOrUrl;
  const m = pathOrUrl.match(/\/chat-media\/(.+)$/); // совместимость со старыми (публичными) URL
  if (m && m[1]) path = decodeURIComponent(m[1].split('?')[0] ?? m[1]);
  const { data } = await supabase.storage.from('chat-media').createSignedUrl(path, 86400);
  return data?.signedUrl ?? null;
}
export async function sendFriendMsg(friendId: string, text: string, opts?: { replyTo?: string | null; kind?: string; media?: string | null }): Promise<void> {
  // Доп.параметры (kind/media) шлём ТОЛЬКО для медиа — иначе текст совместим со старой сигнатурой (до миграции 30).
  const body: Record<string, unknown> = { p_friend: friendId, p_text: text, p_reply_to: opts?.replyTo ?? null };
  if (opts?.kind && opts.kind !== 'text') { body.p_kind = opts.kind; body.p_media = opts.media ?? null; }
  const { error } = await supabase.rpc('send_friend_msg', body);
  if (error) throw new Error(error.message);
}

export async function listConversations(): Promise<ConversationInfo[]> {
  const { data } = await supabase.rpc('list_conversations');
  return (data as ConversationInfo[]) ?? [];
}
export async function listConversationInvites(): Promise<ConvInvite[]> {
  const { data } = await supabase.rpc('list_conversation_invites');
  return (data as ConvInvite[]) ?? [];
}
export async function createConversation(title: string, inviteeIds: string[]): Promise<string> {
  const { data, error } = await supabase.rpc('create_conversation', { p_title: title, p_invitees: inviteeIds });
  if (error) throw new Error(error.message);
  return data as string;
}
export async function respondConversationInvite(convId: string, accept: boolean): Promise<void> {
  const { error } = await supabase.rpc('respond_conversation_invite', { p_conv: convId, p_accept: accept });
  if (error) throw new Error(error.message);
}
export async function inviteToConversation(convId: string, userId: string): Promise<void> {
  const { error } = await supabase.rpc('invite_to_conversation', { p_conv: convId, p_user: userId });
  if (error) throw new Error(error.message);
}
export async function leaveConversation(convId: string): Promise<void> {
  await supabase.rpc('leave_conversation', { p_conv: convId });
}
export async function getConversationMessages(convId: string): Promise<ConvMsg[]> {
  const { data } = await supabase.rpc('get_conversation_messages', { p_conv: convId });
  return (data as ConvMsg[]) ?? [];
}
export async function sendConversationMsg(convId: string, text: string, opts?: { replyTo?: string | null; kind?: string; media?: string | null }): Promise<void> {
  const body: Record<string, unknown> = { p_conv: convId, p_text: text, p_reply_to: opts?.replyTo ?? null };
  if (opts?.kind && opts.kind !== 'text') { body.p_kind = opts.kind; body.p_media = opts.media ?? null; }
  const { error } = await supabase.rpc('send_conversation_msg', body);
  if (error) throw new Error(error.message);
}

// ── Статус дружбы с конкретным пользователем (для кнопки в профиле) ──────────
export type FriendStatus = 'none' | 'outgoing' | 'incoming' | 'friends';
export async function getFriendshipStatus(otherId: string): Promise<FriendStatus> {
  const me = await uid();
  const { data } = await supabase.from('friendships')
    .select('requester_id,addressee_id,status')
    .or(`and(requester_id.eq.${me},addressee_id.eq.${otherId}),and(requester_id.eq.${otherId},addressee_id.eq.${me})`)
    .maybeSingle();
  if (!data) return 'none';
  if (data.status === 'accepted') return 'friends';
  return data.requester_id === me ? 'outgoing' : 'incoming';
}

// ── Непрочитанные сообщения + read-receipts ──────────────────────────────────
export async function markChatRead(key: string): Promise<void> { await supabase.rpc('mark_chat_read', { p_key: key }); }
export async function unreadCounts(): Promise<Record<string, number>> {
  const { data } = await supabase.rpc('unread_counts');
  const map: Record<string, number> = {};
  for (const r of (data as { chat_key: string; n: number }[]) ?? []) map[r.chat_key] = Number(r.n);
  return map;
}
export async function chatPeerRead(key: string): Promise<string | null> {
  const { data } = await supabase.rpc('chat_peer_read', { p_key: key });
  return (data as string | null) ?? null;
}
