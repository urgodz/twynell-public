-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ Twynell — схема для Supabase (Postgres + Row Level Security).                ║
-- ║ Запустите ЦЕЛИКОМ в Supabase → SQL Editor → New query → Run.               ║
-- ║                                                                            ║
-- ║ Модель безопасности: доступ к данным ограничивает RLS (а не секретность    ║
-- ║ ключа). Каждый видит только своё и явно разрешённое (друзья / пара).       ║
-- ║ Фото и сообщения хранятся ТОЛЬКО шифротекстом (E2EE на клиенте).           ║
-- ║ Логику с проверками (код комнаты, 3 рубежа входа) выносим в SECURITY       ║
-- ║ DEFINER функции — клиент не может её обойти.                               ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

create extension if not exists pgcrypto;

-- ════════════════════════ ТАБЛИЦЫ ════════════════════════

-- Профиль (зеркало auth.users). couple_id — для «парных» функций.
create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  email        text unique not null,
  display_name text not null default 'partner',
  couple_id    uuid,
  created_at   timestamptz not null default now()
);

-- Пара (для трекера/альбома/мессенджера — это всегда двое).
create table if not exists public.couples (
  id                      uuid primary key default gen_random_uuid(),
  invite_code             text unique not null,
  relationship_start_date date,
  kdf_salt                text not null,   -- соль для общего E2EE-ключа пары
  created_at              timestamptz not null default now()
);

-- Дружба (для совместного просмотра).
create table if not exists public.friendships (
  id           uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status       text not null default 'pending', -- pending | accepted
  created_at   timestamptz not null default now(),
  check (requester_id <> addressee_id),
  unique (requester_id, addressee_id)
);

-- Настроение (по одной записи на пользователя).
create table if not exists public.moods (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  emoji      text not null,
  label      text,
  updated_at timestamptz not null default now()
);

-- Комната хоста (одна на пользователя). Код хранится bcrypt-хэшем (pgcrypto crypt).
create table if not exists public.rooms (
  owner_id     uuid primary key references public.profiles(id) on delete cascade,
  code_hash    text not null,
  allow_direct boolean not null default false,
  updated_at   timestamptz not null default now()
);

-- Заявки и одобренные участники комнаты (3-й рубеж — подтверждение хоста).
create table if not exists public.room_requests (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references public.profiles(id) on delete cascade,
  requester_id uuid not null references public.profiles(id) on delete cascade,
  status       text not null default 'pending', -- pending | approved | denied
  created_at   timestamptz not null default now(),
  unique (owner_id, requester_id)
);

-- Фото альбома пары (метаданные; сам шифротекст — в Storage bucket 'photos').
create table if not exists public.photos (
  id             uuid primary key default gen_random_uuid(),
  couple_id      uuid not null references public.couples(id) on delete cascade,
  uploader_id    uuid not null references public.profiles(id) on delete cascade,
  object_path    text not null,
  iv             text not null,
  caption_cipher text,
  created_at     timestamptz not null default now()
);
create index if not exists idx_photos_couple on public.photos(couple_id, created_at desc);

-- Сообщения мессенджера (E2EE: сервер хранит только шифротекст).
create table if not exists public.messages (
  id         uuid primary key default gen_random_uuid(),
  couple_id  uuid not null references public.couples(id) on delete cascade,
  sender_id  uuid not null references public.profiles(id) on delete cascade,
  ciphertext text not null,
  iv         text not null,
  kind       text not null default 'text',
  created_at timestamptz not null default now()
);
create index if not exists idx_messages_couple on public.messages(couple_id, created_at desc);

-- ════════════════════════ ТРИГГЕР: профиль при регистрации ════════════════════════
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end; $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

-- ════════════════════════ ХЕЛПЕРЫ (SECURITY DEFINER, обходят RLS) ════════════════════════
-- security definer => внутри функции RLS не применяется, поэтому нет рекурсии
-- политик и можно безопасно проверять связи.

create or replace function public.are_friends(a uuid, b uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select exists (
    select 1 from public.friendships
    where status = 'accepted'
      and ((requester_id = a and addressee_id = b) or (requester_id = b and addressee_id = a))
  );
$$;

create or replace function public.my_couple()
returns uuid language sql security definer set search_path = public stable as $$
  select couple_id from public.profiles where id = auth.uid();
$$;

create or replace function public.find_user_by_email(p_email text)
returns uuid language sql security definer set search_path = public stable as $$
  select id from public.profiles where email = lower(p_email);
$$;

-- ════════════════════════ RPC: пара ════════════════════════
create or replace function public.create_couple(p_salt text)
returns table(couple_id uuid, invite_code text)
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_code text;
begin
  v_code := encode(gen_random_bytes(6), 'base64');
  insert into public.couples (invite_code, kdf_salt) values (v_code, p_salt) returning id into v_id;
  update public.profiles set couple_id = v_id where id = auth.uid();
  return query select v_id, v_code;
end; $$;

create or replace function public.join_couple(p_invite text)
returns table(couple_id uuid, kdf_salt text)
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_salt text; v_count int;
begin
  select id, kdf_salt into v_id, v_salt from public.couples where invite_code = p_invite;
  if v_id is null then raise exception 'invite not found'; end if;
  select count(*) into v_count from public.profiles where couple_id = v_id;
  if v_count >= 2 then raise exception 'couple is full'; end if;
  update public.profiles set couple_id = v_id where id = auth.uid();
  return query select v_id, v_salt;
end; $$;

-- ════════════════════════ RPC: комната и 3 рубежа ════════════════════════
-- Установить/обновить свой код комнаты (хранится bcrypt-хэшем).
create or replace function public.set_room_code(p_code text, p_allow_direct boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.rooms (owner_id, code_hash, allow_direct, updated_at)
  values (auth.uid(), crypt(p_code, gen_salt('bf')), coalesce(p_allow_direct, false), now())
  on conflict (owner_id) do update
    set code_hash = excluded.code_hash, allow_direct = excluded.allow_direct, updated_at = now();
end; $$;

-- Рубеж 1 (дружба) + Рубеж 2 (код): создать заявку на вход.
create or replace function public.request_room_join(p_owner uuid, p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_hash text; v_req uuid;
begin
  if not public.are_friends(auth.uid(), p_owner) then raise exception 'not a friend of host'; end if;
  select code_hash into v_hash from public.rooms where owner_id = p_owner;
  if v_hash is null or crypt(p_code, v_hash) <> v_hash then raise exception 'wrong code'; end if;
  insert into public.room_requests (owner_id, requester_id, status)
  values (p_owner, auth.uid(), 'pending')
  on conflict (owner_id, requester_id) do update set status = 'pending', created_at = now()
  returning id into v_req;
  return v_req;
end; $$;

-- Рубеж 3: хост одобряет/отклоняет.
create or replace function public.resolve_room_join(p_request uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.room_requests set status = case when p_approve then 'approved' else 'denied' end
  where id = p_request and owner_id = auth.uid();
  if not found then raise exception 'request not found'; end if;
end; $$;

-- Разрешён ли гостю медиа-канал с хостом (для realtime-сигналинга).
create or replace function public.is_room_member(p_owner uuid, p_user uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select p_owner = p_user or exists (
    select 1 from public.room_requests
    where owner_id = p_owner and requester_id = p_user and status = 'approved'
  );
$$;

-- ════════════════════════ RLS ════════════════════════
alter table public.profiles      enable row level security;
alter table public.couples       enable row level security;
alter table public.friendships   enable row level security;
alter table public.moods         enable row level security;
alter table public.rooms         enable row level security;
alter table public.room_requests enable row level security;
alter table public.photos        enable row level security;
alter table public.messages      enable row level security;

-- profiles: своё + друзья + партнёр по паре.
create policy profiles_select on public.profiles for select using (
  id = auth.uid() or public.are_friends(auth.uid(), id) or (couple_id is not null and couple_id = public.my_couple())
);
create policy profiles_update on public.profiles for update using (id = auth.uid());
-- ВНИМАНИЕ: эта политика разрешает строку целиком, но RLS не ограничивает КОЛОНКИ.
-- Защиту служебных полей (role/banned/vip_until/couple_id/email/name_emoji…) от
-- прямого UPDATE через PostgREST обеспечивает триггер guard_profile_columns
-- (см. migrations/12_profiles_update_guard.sql). Привилегированные изменения —
-- только через SECURITY DEFINER функции admin_*/*_couple.

-- couples: только участники своей пары.
create policy couples_select on public.couples for select using (id = public.my_couple());
create policy couples_update on public.couples for update using (id = public.my_couple());

-- friendships: где участвую.
create policy friendships_select on public.friendships for select using (auth.uid() in (requester_id, addressee_id));
create policy friendships_insert on public.friendships for insert with check (requester_id = auth.uid());
create policy friendships_update on public.friendships for update using (addressee_id = auth.uid());
create policy friendships_delete on public.friendships for delete using (auth.uid() in (requester_id, addressee_id));

-- moods: своё (upsert), читать — своё + друзья + партнёр.
create policy moods_select on public.moods for select using (
  user_id = auth.uid() or public.are_friends(auth.uid(), user_id)
  or (select couple_id from public.profiles where id = user_id) = public.my_couple()
);
create policy moods_upsert on public.moods for insert with check (user_id = auth.uid());
create policy moods_update on public.moods for update using (user_id = auth.uid());

-- rooms: владелец управляет; друзья видят флаг allow_direct (код не виден — только хэш).
create policy rooms_owner on public.rooms for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy rooms_friends_select on public.rooms for select using (public.are_friends(auth.uid(), owner_id));

-- room_requests: хост и заявитель видят свои; заявки создаются через RPC.
create policy reqs_select on public.room_requests for select using (auth.uid() in (owner_id, requester_id));

-- photos/messages: только участники соответствующей пары.
create policy photos_all on public.photos for all
  using (couple_id = public.my_couple()) with check (couple_id = public.my_couple());
create policy messages_all on public.messages for all
  using (couple_id = public.my_couple()) with check (couple_id = public.my_couple());

-- ════════════════════════ STORAGE: приватный бакет 'photos' ════════════════════════
insert into storage.buckets (id, name, public) values ('photos', 'photos', false)
on conflict (id) do nothing;

-- Доступ к объектам только участникам пары; путь объекта: '<couple_id>/<file>'.
create policy photos_storage_all on storage.objects for all
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = public.my_couple()::text)
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = public.my_couple()::text);

-- ════════════════════════ REALTIME ════════════════════════
-- room_requests транслируются хосту (заявки на вход) и заявителю (одобрение).
alter publication supabase_realtime add table public.room_requests;
alter publication supabase_realtime add table public.moods;

-- Готово. Проверьте политики в Supabase → Authentication / Table editor (RLS = on).
