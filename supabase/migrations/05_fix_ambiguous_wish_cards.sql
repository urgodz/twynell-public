-- ╔══ Фикс «couple_id is ambiguous» + карточки товаров в виш-листе ══╗
-- Запустите в Supabase → SQL Editor (после 04).

-- ФИКС: имя выходного поля couple_id конфликтовало с колонкой profiles.couple_id.
-- Квалифицируем ВСЕ обращения к колонкам алиасом таблицы.
create or replace function public.create_couple(p_salt text)
returns table(couple_id uuid, invite_code text)
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_code text;
begin
  if (select p.couple_id from public.profiles p where p.id = auth.uid()) is not null then
    raise exception 'У вас уже есть пара (на аккаунт — только одна)'; end if;
  v_code := upper(substr(md5(gen_random_uuid()::text), 1, 8));
  insert into public.couples (invite_code, kdf_salt) values (v_code, p_salt) returning id into v_id;
  update public.profiles as p set couple_id = v_id where p.id = auth.uid();
  return query select v_id, v_code;
end; $$;

create or replace function public.join_couple(p_invite text)
returns table(couple_id uuid, kdf_salt text)
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_salt text; v_count int;
begin
  if (select p.couple_id from public.profiles p where p.id = auth.uid()) is not null then
    raise exception 'У вас уже есть пара (на аккаунт — только одна)'; end if;
  select c.id, c.kdf_salt into v_id, v_salt from public.couples c where c.invite_code = p_invite;
  if v_id is null then raise exception 'Код приглашения не найден'; end if;
  select count(*) into v_count from public.profiles p where p.couple_id = v_id;
  if v_count >= 2 then raise exception 'В этой паре уже двое'; end if;
  update public.profiles as p set couple_id = v_id where p.id = auth.uid();
  return query select v_id, v_salt;
end; $$;

-- Карточки товаров в виш-листе: ссылка, заголовок, картинка, цена.
alter table public.wishlist add column if not exists url       text;
alter table public.wishlist add column if not exists title     text;
alter table public.wishlist add column if not exists image_url text;
alter table public.wishlist add column if not exists price     text;
