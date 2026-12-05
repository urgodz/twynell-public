-- ╔══ Логины, дата рождения, создатель, инвайт-коды ══╗
-- Запустите в Supabase → SQL Editor (после 01_login_by_name.sql).

-- 1) Колонки профиля
alter table public.profiles add column if not exists username   text;
alter table public.profiles add column if not exists birth_date date;
alter table public.profiles add column if not exists is_creator boolean not null default false;
create unique index if not exists profiles_username_lower_key
  on public.profiles (lower(username)) where username is not null;

-- 2) Инвайт-коды создателя (дают право зарегистрировать 4-символьный логин)
create table if not exists public.invite_codes (
  code       text primary key,
  created_by uuid references public.profiles(id) on delete set null,
  used_by    uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  used_at    timestamptz
);
alter table public.invite_codes enable row level security;
create policy invite_owner_select on public.invite_codes for select using (created_by = auth.uid());

-- 3) Вход по логину — теперь по username (с фолбэком на display_name).
create or replace function public.email_for_login(p_login text)
returns text language sql security definer set search_path = public stable as $$
  select email from public.profiles
  where lower(username) = lower(p_login) or lower(display_name) = lower(p_login)
  order by (lower(username) = lower(p_login)) desc limit 1;
$$;

-- 4) Проверка логина ДО регистрации: >=5 символов; 4 — только с валидным инвайтом.
create or replace function public.check_username(p_username text, p_invite text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_len int := length(coalesce(p_username,'')); v_invite_ok boolean := false;
begin
  if p_username !~ '^[A-Za-z0-9_]+$' then raise exception 'Только латиница, цифры и _'; end if;
  if exists (select 1 from public.profiles where lower(username) = lower(p_username)) then
    raise exception 'Логин занят'; end if;
  if p_invite is not null and p_invite <> '' then
    v_invite_ok := exists (select 1 from public.invite_codes where code = p_invite and used_by is null);
    if not v_invite_ok then raise exception 'Инвайт-код недействителен'; end if;
  end if;
  if v_len < 4 then raise exception 'Логин слишком короткий'; end if;
  if v_len = 4 and not v_invite_ok then raise exception 'Логин из 4 символов — только по инвайт-коду'; end if;
  return true; -- >=5 всегда ок; 4 с инвайтом ок
end; $$;

-- 5) Создатель генерирует инвайт-коды.
create or replace function public.generate_invite()
returns text language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and is_creator) then
    raise exception 'Только создатель может выдавать инвайты'; end if;
  v_code := 'INV-' || upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 8));
  insert into public.invite_codes (code, created_by) values (v_code, auth.uid());
  return v_code;
end; $$;

-- 6) Триггер профиля: пишем username/birth_date и гасим инвайт.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_username text := new.raw_user_meta_data->>'username';
        v_birth date := nullif(new.raw_user_meta_data->>'birth_date','')::date;
        v_invite text := new.raw_user_meta_data->>'invite';
begin
  insert into public.profiles (id, email, display_name, username, birth_date)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'display_name', v_username, split_part(new.email,'@',1)),
          v_username, v_birth)
  on conflict (id) do nothing;
  if v_invite is not null and v_invite <> '' then
    update public.invite_codes set used_by = new.id, used_at = now() where code = v_invite and used_by is null;
  end if;
  return new;
end; $$;

-- 7) Создатель «god» + дата рождения 23.10.0666.
update public.profiles
set username = 'god', is_creator = true, birth_date = date '0666-10-23'
where lower(display_name) = 'god' or lower(username) = 'god';
