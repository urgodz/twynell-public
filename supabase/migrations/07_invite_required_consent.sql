-- ╔══ Регистрация только по инвайту + согласия + фиксация IP ══╗
-- Запустите в Supabase → SQL Editor (после создания таблиц).
-- ИСПРАВЛЕНО: сначала вставляем профиль, ПОТОМ гасим инвайт — иначе нарушался
-- внешний ключ invite_codes.used_by → profiles (ошибка добавления данных).

-- 1) Колонки для согласия и IP
alter table public.profiles add column if not exists consent_at timestamptz;
alter table public.profiles add column if not exists consent_ip text;

-- 2) Предварительная валидация логина/инвайта (для понятной ошибки до signUp)
create or replace function public.check_username(p_username text, p_invite text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_len int := length(coalesce(p_username,''));
begin
  if p_username !~ '^[A-Za-z0-9_]+$' then raise exception 'Только латиница, цифры и _'; end if;
  if v_len < 4 then raise exception 'Логин слишком короткий (мин. 4 символа)'; end if;
  if exists (select 1 from public.profiles where lower(username) = lower(p_username)) then
    raise exception 'Логин занят'; end if;
  if p_invite is null or p_invite = '' then
    raise exception 'Регистрация доступна только по инвайт-коду'; end if;
  if not exists (select 1 from public.invite_codes where code = p_invite and used_by is null) then
    raise exception 'Инвайт-код недействителен или уже использован'; end if;
  return true;
end; $$;

-- 3) Триггер: проверки → ВСТАВКА ПРОФИЛЯ → активация инвайта
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_username text := new.raw_user_meta_data->>'username';
  v_birth date := nullif(new.raw_user_meta_data->>'birth_date', '')::date;
  v_invite text := new.raw_user_meta_data->>'invite';
  v_ip text := new.raw_user_meta_data->>'consent_ip';
begin
  if v_invite is null or v_invite = '' then
    raise exception 'Регистрация доступна только по инвайт-коду';
  end if;
  if not exists (select 1 from public.invite_codes where code = v_invite and used_by is null) then
    raise exception 'Инвайт-код недействителен или уже использован';
  end if;
  if exists (select 1 from public.profiles where lower(username) = lower(v_username)) then
    raise exception 'Логин уже занят';
  end if;

  insert into public.profiles (id, email, display_name, username, birth_date, consent_at, consent_ip)
  values (
    new.id, new.email,
    coalesce(new.raw_user_meta_data->>'display_name', v_username, split_part(new.email, '@', 1)),
    v_username, v_birth, now(), v_ip
  )
  on conflict (id) do nothing;

  if found then
    update public.invite_codes set used_by = new.id, used_at = now()
    where code = v_invite and used_by is null;
    if not found then
      raise exception 'Не удалось активировать инвайт-код (возможно, он уже использован)';
    end if;
  end if;

  return new;
end; $$;

-- 4) Привязка триггера к auth.users
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
