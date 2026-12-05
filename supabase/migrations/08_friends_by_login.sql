-- ╔══ Поиск пользователя по ЛОГИНУ (а не по email) ══╗
-- Запустите в Supabase → SQL Editor (после 07). Email больше нигде не показываем.
create or replace function public.find_user_by_login(p_login text)
returns uuid language sql security definer set search_path = public stable as $$
  select id from public.profiles
  where lower(username) = lower(p_login) or lower(display_name) = lower(p_login)
  order by (lower(username) = lower(p_login)) desc
  limit 1;
$$;
