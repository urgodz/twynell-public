-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 14 — Модерация: мут, кик, предупреждения.                                  ║
-- ║ Модератор+: мут, размут, кик, варн. Админ+: всё + бан + роль.               ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

-- 1) muted_until для запрета чата
alter table public.profiles add column if not exists muted_until timestamptz;

-- 2) is_muted — проверка мута
create or replace function public.is_muted(p_user uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select coalesce((select muted_until is not null and muted_until > now() from public.profiles where id = p_user), false);
$$;

-- 3) Мут пользователя (модератор+) + удаление сообщений
create or replace function public.mod_mute_user(p_user uuid, p_minutes int default 60)
returns void language plpgsql security definer set search_path = public as $$
declare v_target_role text;
begin
  if not public.is_mod_or_above() then raise exception 'forbidden'; end if;
  select role into v_target_role from public.profiles where id = p_user;
  if v_target_role in ('creator','admin') then raise exception 'Нельзя замутить админа или создателя'; end if;
  if p_user = auth.uid() then raise exception 'Нельзя замутить себя'; end if;
  update public.profiles set muted_until = now() + (p_minutes || ' minutes')::interval where id = p_user;
  -- Удаляем все сообщения замьюченного из админ-чата, чата друзей и чата пары
  delete from public.admin_chat where sender_id = p_user;
  delete from public.friend_messages where sender_id = p_user;
  delete from public.messages where sender_id = p_user;
end; $$;

-- 4) Размут
create or replace function public.mod_unmute(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_or_above() then raise exception 'forbidden'; end if;
  update public.profiles set muted_until = null where id = p_user;
end; $$;

-- 5) Проверка мута в админ-чате
create or replace function public.admin_chat_send(p_text text, p_reply_to uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_or_above() then raise exception 'forbidden'; end if;
  if public.is_muted(auth.uid()) then raise exception 'Вы замучены и не можете писать в чат'; end if;
  insert into public.admin_chat (sender_id, text, reply_to) values (auth.uid(), trim(p_text), p_reply_to);
end; $$;

-- 6) Проверка мута в чате друзей
drop function if exists public.send_friend_msg(uuid, text);
create or replace function public.send_friend_msg(p_friend uuid, p_text text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_text is null or trim(p_text) = '' then raise exception 'пустое сообщение'; end if;
  if public.is_muted(auth.uid()) then raise exception 'Вы замучены и не можете отправлять сообщения'; end if;
  if not exists (select 1 from public.friendships where status = 'accepted'
    and ((requester_id = auth.uid() and addressee_id = p_friend)
      or (requester_id = p_friend and addressee_id = auth.uid()))) then
    raise exception 'не друзья';
  end if;
  insert into public.friend_messages (sender_id, friend_id, text) values (auth.uid(), p_friend, trim(p_text));
end; $$;

-- 7) admin_list_users: добавить muted_until
drop function if exists public.admin_list_users();
create or replace function public.admin_list_users()
returns table(
  id uuid, username text, display_name text, email text,
  name_emoji text, banned boolean, is_creator boolean,
  role text, banned_until timestamptz, vip_until timestamptz,
  muted_until timestamptz
)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_or_above() then raise exception 'forbidden'; end if;
  return query
    select p.id, p.username, p.display_name,
           case when auth.uid() = p.id or public.is_admin_or_above() then p.email else null end,
           p.name_emoji, (p.banned_until is not null and p.banned_until > now()) as banned,
           (p.role = 'creator') as is_creator,
           p.role, p.banned_until, p.vip_until, p.muted_until
    from public.profiles p order by p.created_at;
end; $$;

-- 8) Защита muted_until в guard триггере
create or replace function public.guard_profile_columns()
returns trigger language plpgsql security invoker set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.role         := old.role;
    new.is_creator   := old.is_creator;
    new.banned       := old.banned;
    new.banned_until := old.banned_until;
    new.vip_until    := old.vip_until;
    new.muted_until  := old.muted_until;
    new.couple_id    := old.couple_id;
    new.email        := old.email;
    new.username     := old.username;
    new.name_emoji   := old.name_emoji;
  end if;
  return new;
end; $$;

-- 9) Гранты
grant execute on function public.mod_mute_user(uuid, int) to authenticated;
grant execute on function public.mod_unmute(uuid) to authenticated;
