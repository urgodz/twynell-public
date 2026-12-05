-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 30 — Медиа в чатах (фото + голосовые) для чатов с друзьями и бесед.          ║
-- ║ Файлы — в публичном бакете chat-media (папка по uid). Парный чат остаётся    ║
-- ║ текстовым E2EE (для приватных фото — Альбом).                                ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

insert into storage.buckets (id, name, public) values ('chat-media', 'chat-media', true)
on conflict (id) do nothing;
drop policy if exists chat_media_read on storage.objects;
drop policy if exists chat_media_write on storage.objects;
create policy chat_media_read  on storage.objects for select using (bucket_id = 'chat-media');
create policy chat_media_write on storage.objects for insert
  with check (bucket_id = 'chat-media' and (storage.foldername(name))[1] = auth.uid()::text);

alter table public.friend_messages       add column if not exists kind text not null default 'text';
alter table public.friend_messages       add column if not exists media_url text;
alter table public.conversation_messages add column if not exists kind text not null default 'text';
alter table public.conversation_messages add column if not exists media_url text;

-- ── Друзья: отправка с медиа ──
drop function if exists public.send_friend_msg(uuid, text, uuid);
create or replace function public.send_friend_msg(p_friend uuid, p_text text, p_reply_to uuid default null, p_kind text default 'text', p_media text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(p_text), '') = '' and coalesce(p_media, '') = '' then raise exception 'пустое сообщение'; end if;
  if public.is_muted(auth.uid()) then raise exception 'Вы замучены и не можете отправлять сообщения'; end if;
  if not exists (select 1 from public.friendships where status = 'accepted'
    and ((requester_id = auth.uid() and addressee_id = p_friend)
      or (requester_id = p_friend and addressee_id = auth.uid()))) then
    raise exception 'не друзья';
  end if;
  insert into public.friend_messages (sender_id, friend_id, text, reply_to, kind, media_url)
  values (auth.uid(), p_friend, coalesce(trim(p_text), ''), p_reply_to, coalesce(p_kind, 'text'), p_media);
end; $$;
grant execute on function public.send_friend_msg(uuid, text, uuid, text, text) to authenticated;

drop function if exists public.get_friend_messages(uuid);
create or replace function public.get_friend_messages(p_friend uuid)
returns table(
  id uuid, sender_id uuid, text text, created_at timestamptz,
  reply_to uuid, reply_text text, reply_name text, kind text, media_url text
)
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.friendships where status = 'accepted'
    and ((requester_id = auth.uid() and addressee_id = p_friend)
      or (requester_id = p_friend and addressee_id = auth.uid()))) then
    raise exception 'не друзья';
  end if;
  return query
    select fm.id, fm.sender_id, fm.text, fm.created_at,
           fm.reply_to, r.text, rp.display_name, fm.kind, fm.media_url
    from public.friend_messages fm
    left join public.friend_messages r on r.id = fm.reply_to
    left join public.profiles rp on rp.id = r.sender_id
    where (fm.sender_id = auth.uid() and fm.friend_id = p_friend)
       or (fm.sender_id = p_friend and fm.friend_id = auth.uid())
    order by fm.created_at desc
    limit 100;
end; $$;
grant execute on function public.get_friend_messages(uuid) to authenticated;

-- ── Беседы: отправка с медиа ──
drop function if exists public.send_conversation_msg(uuid, text, uuid);
create or replace function public.send_conversation_msg(p_conv uuid, p_text text, p_reply_to uuid default null, p_kind text default 'text', p_media text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_conv_member(p_conv) then raise exception 'Вы не участник беседы'; end if;
  if coalesce(trim(p_text), '') = '' and coalesce(p_media, '') = '' then return; end if;
  insert into public.conversation_messages (conversation_id, sender_id, text, reply_to, kind, media_url)
  values (p_conv, auth.uid(), left(coalesce(p_text, ''), 4000), p_reply_to, coalesce(p_kind, 'text'), p_media);
end; $$;
grant execute on function public.send_conversation_msg(uuid, text, uuid, text, text) to authenticated;

drop function if exists public.get_conversation_messages(uuid);
create or replace function public.get_conversation_messages(p_conv uuid)
returns table(
  id uuid, sender_id uuid, display_name text, avatar_path text, name_color text, role text,
  text text, reply_to uuid, reply_text text, reply_name text, highlight text, created_at timestamptz,
  kind text, media_url text
)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_conv_member(p_conv) then raise exception 'Вы не участник беседы'; end if;
  return query
    select cm.id, cm.sender_id, p.display_name, p.avatar_path, p.name_color, p.role,
           cm.text, cm.reply_to, r.text, rp.display_name, cm.highlight, cm.created_at,
           cm.kind, cm.media_url
    from public.conversation_messages cm
    join public.profiles p on p.id = cm.sender_id
    left join public.conversation_messages r on r.id = cm.reply_to
    left join public.profiles rp on rp.id = r.sender_id
    where cm.conversation_id = p_conv
    order by cm.created_at asc
    limit 300;
end; $$;
grant execute on function public.get_conversation_messages(uuid) to authenticated;
