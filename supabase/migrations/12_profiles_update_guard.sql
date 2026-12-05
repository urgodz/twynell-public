-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 12 — Защита profiles от privilege escalation через прямой UPDATE.           ║
-- ║                                                                            ║
-- ║ Проблема: RLS-политика profiles_update (id = auth.uid()) разрешает строку  ║
-- ║ целиком, но НЕ ограничивает колонки. Любой залогиненный пользователь мог   ║
-- ║   supabase.from('profiles').update({ role:'creator' })                     ║
-- ║ и стать создателем/админом, выдать себе VIP, снять бан и т.п.              ║
-- ║                                                                            ║
-- ║ Решение: BEFORE UPDATE триггер откатывает попытку изменить служебные поля, ║
-- ║ если апдеж пришёл от обычной роли PostgREST ('authenticated'/'anon').      ║
-- ║ Легитимные изменения идут через SECURITY DEFINER функции (admin_set_role,  ║
-- ║ admin_set_ban, admin_set_vip, admin_unban, admin_set_emoji, create_couple, ║
-- ║ join_couple, expire_vip) — они выполняются как владелец (postgres), там    ║
-- ║ current_user НЕ 'authenticated', поэтому триггер их не трогает.            ║
-- ║                                                                            ║
-- ║ Пользователю по-прежнему можно менять свои НЕслужебные поля напрямую:      ║
-- ║ display_name, bio, socials, avatar_path (uploadAvatar пишет avatar_path).  ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

create or replace function public.guard_profile_columns()
returns trigger language plpgsql security invoker set search_path = public as $$
begin
  -- Прямой апдеж пользователя через PostgREST: фиксируем служебные поля.
  if current_user in ('authenticated', 'anon') then
    new.role         := old.role;
    new.is_creator   := old.is_creator;
    new.banned       := old.banned;
    new.banned_until := old.banned_until;
    new.vip_until    := old.vip_until;
    new.couple_id    := old.couple_id;
    new.email        := old.email;
    new.username     := old.username;
    new.name_emoji   := old.name_emoji;  -- иначе обход ограничения эмодзи создателя
  end if;
  -- Привилегированные роли (SECURITY DEFINER → postgres; service_role) — без изменений.
  return new;
end; $$;

drop trigger if exists guard_profile_columns on public.profiles;
create trigger guard_profile_columns
  before update on public.profiles
  for each row execute function public.guard_profile_columns();
