-- Вход по логину (display_name), а не только по email.
-- Запустите в Supabase → SQL Editor. Резолвит email по логину для signIn.
-- (Полноценные username c уникальностью/мин.длиной/инвайтами — отдельный этап.)
create or replace function public.email_for_login(p_login text)
returns text language sql security definer set search_path = public stable as $$
  select email from public.profiles where lower(display_name) = lower(p_login) limit 1;
$$;
