-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 19 — Правила логинов + отображение инвайтера в профиле.                      ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

-- 1) Обновлённая проверка логина
drop function if exists public.check_username(text, text);
drop function if exists public.check_username(text, text, uuid);
create or replace function public.check_username(p_username text, p_invite text default null, p_user_id uuid default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_len int := length(coalesce(p_username,''));
  v_invite_ok boolean := false;
  v_is_creator boolean := false;
begin
  if p_username !~ '^[A-Za-z0-9_]+$' then raise exception 'Только латиница, цифры и _'; end if;

  -- Проверяем, не является ли пользователь создателем
  if p_user_id is not null then
    select (role = 'creator') into v_is_creator from public.profiles where id = p_user_id;
  end if;

  -- Проверяем существующий логин (исключая свой)
  if exists (select 1 from public.profiles where lower(username) = lower(p_username) and (p_user_id is null or id <> p_user_id)) then
    raise exception 'Логин занят';
  end if;

  -- Валидация инвайта
  if p_invite is not null and p_invite <> '' then
    v_invite_ok := exists (select 1 from public.invite_codes where code = p_invite and used_by is null);
    if not v_invite_ok then raise exception 'Инвайт-код недействителен'; end if;
  end if;

  -- Правила длины:
  --   Создатель: >= 3
  --   С инвайтом: >= 4
  --   Без инвайта: >= 5
  if v_is_creator then
    if v_len < 3 then raise exception 'Создатель может использовать логин от 3 символов'; end if;
  elsif v_invite_ok then
    if v_len < 4 then raise exception 'С инвайт-кодом минимальная длина логина — 4 символа'; end if;
  else
    if v_len < 5 then raise exception 'Минимальная длина логина — 5 символов'; end if;
  end if;

  return true;
end; $$;

-- 2) Получить информацию о том, КТО заинвайтил пользователя
create or replace function public.get_inviter(p_user_id uuid)
returns table(inviter_id uuid, inviter_username text, inviter_display_name text, invite_code text, invited_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  return query
    select ic.created_by as inviter_id,
           p.username as inviter_username,
           p.display_name as inviter_display_name,
           ic.code as invite_code,
           ic.used_at as invited_at
    from public.invite_codes ic
    left join public.profiles p on p.id = ic.created_by
    where ic.used_by = p_user_id
    limit 1;
end; $$;

grant execute on function public.get_inviter(uuid) to authenticated;

-- 3) Обновляем get_public_profile чтобы включить инфа об инвайтере
drop function if exists public.get_public_profile(text);
create or replace function public.get_public_profile(p_login text)
returns table(
  id uuid, username text, display_name text, name_emoji text,
  avatar_path text, bio text, socials jsonb, role text, name_color text,
  inviter_username text, inviter_display_name text
)
language sql security definer set search_path = public stable as $$
  select
    p.id, p.username, p.display_name, p.name_emoji,
    p.avatar_path, p.bio, p.socials, p.role, p.name_color,
    ip.username as inviter_username,
    ip.display_name as inviter_display_name
  from public.profiles p
  left join public.invite_codes ic on ic.used_by = p.id
  left join public.profiles ip on ip.id = ic.created_by
  where lower(p.username) = lower(p_login) or lower(p.display_name) = lower(p_login)
  limit 1;
$$;
grant execute on function public.get_public_profile(text) to anon, authenticated;

-- 4) Функция смены логина (с валидацией)
create or replace function public.change_username(p_new_username text, p_invite text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_my_role text;
begin
  v_my_role := public.my_role();
  -- Только создатель может менять уже установленный логин
  if v_my_role != 'creator' and exists (select 1 from public.profiles where id = auth.uid() and username is not null and username != '') then
    raise exception 'Только создатель может менять существующий логин';
  end if;
  perform public.check_username(p_new_username, p_invite, auth.uid());
  update public.profiles set username = p_new_username where id = auth.uid();
end; $$;

grant execute on function public.change_username(text, text) to authenticated;
