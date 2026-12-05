-- ╔══ Фикс gen_random_bytes + одна пара на аккаунт + аватары + виш-лист ══╗
-- Запустите в Supabase → SQL Editor (после 03_admin.sql).

-- 1) ФИКС: gen_random_bytes (pgcrypto) недоступен в search_path=public в Supabase.
--    Используем md5(gen_random_uuid()) — без зависимости от pgcrypto.
--    Заодно: пару можно создать/вступить ТОЛЬКО если её ещё нет (одна на аккаунт).
create or replace function public.create_couple(p_salt text)
returns table(couple_id uuid, invite_code text)
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_code text;
begin
  if (select couple_id from public.profiles where id = auth.uid()) is not null then
    raise exception 'У вас уже есть пара (на аккаунт — только одна)'; end if;
  v_code := upper(substr(md5(gen_random_uuid()::text), 1, 8));
  insert into public.couples (invite_code, kdf_salt) values (v_code, p_salt) returning id into v_id;
  update public.profiles set couple_id = v_id where id = auth.uid();
  return query select v_id, v_code;
end; $$;

create or replace function public.join_couple(p_invite text)
returns table(couple_id uuid, kdf_salt text)
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_salt text; v_count int;
begin
  if (select couple_id from public.profiles where id = auth.uid()) is not null then
    raise exception 'У вас уже есть пара (на аккаунт — только одна)'; end if;
  select id, kdf_salt into v_id, v_salt from public.couples where invite_code = p_invite;
  if v_id is null then raise exception 'Код приглашения не найден'; end if;
  select count(*) into v_count from public.profiles where couple_id = v_id;
  if v_count >= 2 then raise exception 'В этой паре уже двое'; end if;
  update public.profiles set couple_id = v_id where id = auth.uid();
  return query select v_id, v_salt;
end; $$;

create or replace function public.generate_invite()
returns text language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and is_creator) then
    raise exception 'Только создатель может выдавать инвайты'; end if;
  v_code := 'INV-' || upper(substr(md5(gen_random_uuid()::text), 1, 8));
  insert into public.invite_codes (code, created_by) values (v_code, auth.uid());
  return v_code;
end; $$;

-- 2) Аватары профилей (публичный бакет; писать — только в свою папку <uid>/...)
alter table public.profiles add column if not exists avatar_path text;
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true)
on conflict (id) do nothing;
drop policy if exists avatars_read on storage.objects;
drop policy if exists avatars_write on storage.objects;
drop policy if exists avatars_update on storage.objects;
create policy avatars_read   on storage.objects for select using (bucket_id = 'avatars');
create policy avatars_write  on storage.objects for insert
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatars_update on storage.objects for update
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- 3) Виш-лист пары (плюшка): каждый добавляет желания, второй видит.
create table if not exists public.wishlist (
  id         uuid primary key default gen_random_uuid(),
  couple_id  uuid not null references public.couples(id) on delete cascade,
  author_id  uuid not null references public.profiles(id) on delete cascade,
  text       text not null,
  done       boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_wishlist_couple on public.wishlist(couple_id, created_at desc);
alter table public.wishlist enable row level security;
create policy wishlist_all on public.wishlist for all
  using (couple_id = public.my_couple()) with check (couple_id = public.my_couple());
