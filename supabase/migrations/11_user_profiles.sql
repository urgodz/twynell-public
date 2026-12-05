-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 11 — Профили пользователей: описание (bio) + соцсети + публичный просмотр.  ║
-- ║ Запустить в Supabase → SQL Editor → Run.                                   ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

-- 1) Новые поля профиля
alter table public.profiles add column if not exists bio     text;
alter table public.profiles add column if not exists socials jsonb not null default '{}'::jsonb;

-- 2) Публичный просмотр чужого профиля по логину.
--    SECURITY DEFINER => возвращаем ТОЛЬКО публичные поля (без email),
--    поэтому профиль виден всем, а почта по-прежнему скрыта RLS.
create or replace function public.get_public_profile(p_login text)
returns table(
  id uuid, username text, display_name text, name_emoji text,
  avatar_path text, bio text, socials jsonb, role text
)
language sql security definer set search_path = public stable as $$
  select id, username, display_name, name_emoji, avatar_path, bio, socials, role
  from public.profiles
  where lower(username) = lower(p_login) or lower(display_name) = lower(p_login)
  limit 1;
$$;
grant execute on function public.get_public_profile(text) to anon, authenticated;

-- 3) Редактирование СВОЕГО профиля (bio/соцсети/имя) через безопасную функцию,
--    чтобы не зависеть от широкой update-политики на profiles и не дать менять
--    через неё role/banned. Обновляет только разрешённые поля своей строки.
create or replace function public.update_my_profile(
  p_bio text, p_socials jsonb, p_display_name text default null
)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.profiles
     set bio          = left(coalesce(p_bio, bio), 500),
         socials      = coalesce(p_socials, socials),
         display_name = coalesce(nullif(trim(p_display_name), ''), display_name)
   where id = auth.uid();
end; $$;
grant execute on function public.update_my_profile(text, jsonb, text) to authenticated;
