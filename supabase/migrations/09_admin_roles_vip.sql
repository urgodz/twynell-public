-- ╔══ Twynell: Админ-панель v2 — роли, баны с длительностью, VIP, чат админов ══╗
-- Запустите в Supabase → SQL Editor.
-- СНАЧАЛА дропаем старые версии функций с несовместимыми сигнатурами.
drop function if exists public.admin_list_users();
drop function if exists public.admin_set_emoji(uuid, text);
drop function if exists public.admin_set_ban(uuid, boolean);
drop function if exists public.is_creator_now();
drop function if exists public.is_banned(uuid);
drop function if exists public.request_room_join(uuid, text);

-- 1) Роли: creator > admin > moderator > vip > user
alter table public.profiles add column if not exists role text not null default 'user';
alter table public.profiles add column if not exists banned_until timestamptz;
alter table public.profiles add column if not exists vip_until timestamptz;

-- 2) Таблица админ-чата
create table if not exists public.admin_chat (
  id         uuid primary key default gen_random_uuid(),
  sender_id  uuid not null references public.profiles(id) on delete cascade,
  text       text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_admin_chat_ts on public.admin_chat(created_at desc);

alter table public.admin_chat enable row level security;
drop policy if exists admin_chat_read on public.admin_chat;
drop policy if exists admin_chat_insert on public.admin_chat;
create policy admin_chat_read on public.admin_chat for select using (
  exists (select 1 from public.profiles where id = auth.uid() and role in ('creator','admin','moderator'))
);
create policy admin_chat_insert on public.admin_chat for insert with check (
  exists (select 1 from public.profiles where id = auth.uid() and role in ('creator','admin','moderator')) and sender_id = auth.uid()
);

-- 3) Хелпер: роль текущего пользователя
create or replace function public.my_role()
returns text language sql security definer set search_path = public stable as $$
  select coalesce((select role from public.profiles where id = auth.uid()), 'user');
$$;

-- 4) Хелпер: проверка is_creator (обновлённая)
create or replace function public.is_creator_now()
returns boolean language sql security definer set search_path = public stable as $$
  select coalesce((select role = 'creator' from public.profiles where id = auth.uid()), false);
$$;

-- 5) Хелпер: is_admin_or_above
create or replace function public.is_admin_or_above()
returns boolean language sql security definer set search_path = public stable as $$
  select coalesce((select role in ('creator','admin') from public.profiles where id = auth.uid()), false);
$$;

-- 6) Хелпер: is_mod_or_above
create or replace function public.is_mod_or_above()
returns boolean language sql security definer set search_path = public stable as $$
  select coalesce((select role in ('creator','admin','moderator') from public.profiles where id = auth.uid()), false);
$$;

-- 7) Обновлённая проверка бана (с учётом banned_until)
create or replace function public.is_banned(p_user uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select coalesce((select banned_until is not null and banned_until > now() from public.profiles where id = p_user), false);
$$;

-- 8) Админ/Создатель: список всех пользователей
create or replace function public.admin_list_users()
returns table(
  id uuid, username text, display_name text, email text,
  name_emoji text, banned boolean, is_creator boolean,
  role text, banned_until timestamptz, vip_until timestamptz
)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_or_above() then raise exception 'forbidden'; end if;
  return query
    select p.id, p.username, p.display_name,
           case when auth.uid() = p.id or public.is_admin_or_above() then p.email else null end,
           p.name_emoji, (p.banned_until is not null and p.banned_until > now()) as banned,
           (p.role = 'creator') as is_creator,
           p.role, p.banned_until, p.vip_until
    from public.profiles p order by p.created_at;
end; $$;

-- 9) Админ/Создатель: установить роль пользователю
create or replace function public.admin_set_role(p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare v_my_role text; v_target_role text;
begin
  select role into v_my_role from public.profiles where id = auth.uid();
  select role into v_target_role from public.profiles where id = p_user;
  if v_target_role = 'creator' then raise exception 'Нельзя изменить роль создателя'; end if;
  if p_role not in ('admin','moderator','vip','user') then raise exception 'Недопустимая роль'; end if;
  -- creator может выдать любую роль; admin может выдать moderator/vip/user
  if v_my_role = 'creator' then
    if p_role = 'vip' then
      update public.profiles set role = p_role, vip_until = now() + interval '30 days' where id = p_user;
    else
      update public.profiles set role = p_role where id = p_user;
    end if;
  elsif v_my_role = 'admin' and p_role in ('moderator','vip','user') then
    if p_role = 'vip' then
      update public.profiles set role = p_role, vip_until = now() + interval '30 days' where id = p_user;
    else
      update public.profiles set role = p_role where id = p_user;
    end if;
  else
    raise exception 'Недостаточно прав для выдачи роли %', p_role;
  end if;
  -- При назначении модератора ставим эмодзи 🛡
  if p_role = 'moderator' then
    update public.profiles set name_emoji = '🛡' where id = p_user and name_emoji is null;
  end if;
end; $$;

-- 10) Бан пользователя (админ до 180 дней, создатель — бессрочно)
create or replace function public.admin_ban_user(p_user uuid, p_days int default 0)
returns void language plpgsql security definer set search_path = public as $$
declare v_target_role text;
begin
  select role into v_target_role from public.profiles where id = p_user;
  if v_target_role = 'creator' then raise exception 'Нельзя забанить создателя'; end if;
  if public.is_creator_now() then
    -- Создатель: p_days = 0 → бессрочно (100 лет); иначе на p_days дней
    if p_days <= 0 then
      update public.profiles set banned_until = now() + interval '100 years' where id = p_user;
    else
      update public.profiles set banned_until = now() + (p_days || ' days')::interval where id = p_user;
    end if;
  elsif public.is_admin_or_above() then
    if p_days <= 0 or p_days > 180 then raise exception 'Админ может банить от 1 до 180 дней'; end if;
    if p_user = auth.uid() then raise exception 'Нельзя забанить себя'; end if;
    update public.profiles set banned_until = now() + (p_days || ' days')::interval where id = p_user;
  else
    raise exception 'forbidden';
  end if;
end; $$;

-- 11) Разбан
create or replace function public.admin_unban(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin_or_above() then raise exception 'forbidden'; end if;
  update public.profiles set banned_until = null where id = p_user;
end; $$;

-- 12) Установка эмодзи (создатель/админ могут ставить любые, кроме эксклюзивных создателя)
create or replace function public.admin_set_emoji(p_user uuid, p_emoji text)
returns void language plpgsql security definer set search_path = public as $$
declare v_target_role text; v_creator_emoji text[] := array['👑','⭐','💎','🎀','⚡'];
begin
  if not public.is_admin_or_above() then raise exception 'forbidden'; end if;
  select role into v_target_role from public.profiles where id = p_user;
  -- Эксклюзивные эмодзи создателя может носить только создатель
  if p_emoji = any(v_creator_emoji) and v_target_role != 'creator' then
    raise exception 'Эти эмодзи доступны только создателю';
  end if;
  update public.profiles set name_emoji = nullif(p_emoji, '') where id = p_user;
end; $$;

-- 13) VIP: покупка/выдача (роль + эмодзи-права)
create or replace function public.admin_set_vip(p_user uuid, p_days int default 30)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin_or_above() then raise exception 'forbidden'; end if;
  update public.profiles set role = 'vip', vip_until = now() + (p_days || ' days')::interval where id = p_user;
end; $$;

-- 14) Модератор: кикнуть из комнаты
create or replace function public.mod_kick_room(p_room_owner uuid, p_target uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_or_above() then raise exception 'forbidden'; end if;
  delete from public.room_requests where owner_id = p_room_owner and requester_id = p_target;
end; $$;

-- 15) Админ-чат: отправить сообщение
drop function if exists public.admin_chat_send(text);
create or replace function public.admin_chat_send(p_text text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_or_above() then raise exception 'forbidden'; end if;
  insert into public.admin_chat (sender_id, text) values (auth.uid(), trim(p_text));
end; $$;

-- 16) Админ-чат: список сообщений
drop function if exists public.admin_chat_list();
create or replace function public.admin_chat_list()
returns table(id uuid, sender_id uuid, display_name text, text text, created_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_or_above() then raise exception 'forbidden'; end if;
  return query
    select ac.id, ac.sender_id, p.display_name, ac.text, ac.created_at
    from public.admin_chat ac
    join public.profiles p on p.id = ac.sender_id
    order by ac.created_at desc
    limit 100;
end; $$;

-- 17) Обновлённый request_room_join с проверкой бана через banned_until
create or replace function public.request_room_join(p_owner uuid, p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_hash text; v_req uuid;
begin
  if public.is_banned(auth.uid()) then raise exception 'Аккаунт заблокирован'; end if;
  if not public.are_friends(auth.uid(), p_owner) then raise exception 'not a friend of host'; end if;
  select code_hash into v_hash from public.rooms where owner_id = p_owner;
  if v_hash is null or crypt(p_code, v_hash) <> v_hash then raise exception 'wrong code'; end if;
  insert into public.room_requests (owner_id, requester_id, status)
  values (p_owner, auth.uid(), 'pending')
  on conflict (owner_id, requester_id) do update set status = 'pending', created_at = now()
  returning id into v_req;
  return v_req;
end; $$;

-- 18) VIP с истёкшим сроком автоматически теряют роль
-- (можно запускать через pg_cron или вручную раз в день)
create or replace function public.expire_vip()
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set role = 'user', vip_until = null
  where role = 'vip' and vip_until is not null and vip_until <= now();
end; $$;

-- 19) Обновляем профиль создателя: god получает role = 'creator'
update public.profiles set role = 'creator' where lower(username) = 'god' or lower(display_name) = 'god';

-- 20) При регистрации новый пользователь получает role = 'user' (по умолчанию)
