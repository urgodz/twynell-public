-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 13 — Фикс прав на эмодзи + эмодзи модератора 🔰 + реплаи/аватары в адмчате. ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

-- 1) ФИКС: эксклюзивные эмодзи проверялись по роли ПОЛУЧАТЕЛЯ (v_target_role),
--    поэтому создатель не мог выдать их никому. Проверяем роль ТОГО, КТО ВЫДАЁТ.
--    Заодно: ставить эмодзи ДРУГОМУ может только admin+, а СЕБЕ — любой VIP+
--    (под клиентский пикер, который показан vip/moderator/admin/creator).
create or replace function public.admin_set_emoji(p_user uuid, p_emoji text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_my_role text := public.my_role();
  v_creator_emoji text[] := array['👑','⭐','💎','🎀','⚡'];
begin
  -- Эксклюзивные эмодзи создателя может ВЫДАВАТЬ только создатель.
  if p_emoji = any(v_creator_emoji) and v_my_role <> 'creator' then
    raise exception 'Эти эмодзи может выдавать только создатель';
  end if;
  -- Кому ставим: себе — любой VIP+, другому — только admin/creator.
  if p_user <> auth.uid() then
    if v_my_role not in ('creator','admin') then raise exception 'forbidden'; end if;
  else
    if v_my_role not in ('creator','admin','moderator','vip') then raise exception 'forbidden'; end if;
  end if;
  update public.profiles set name_emoji = nullif(p_emoji, '') where id = p_user;
end; $$;

-- 2) Эмодзи модератора по умолчанию — 🔰 (как в интерфейсе), а не 🛡.
create or replace function public.admin_set_role(p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare v_my_role text; v_target_role text;
begin
  select role into v_my_role from public.profiles where id = auth.uid();
  select role into v_target_role from public.profiles where id = p_user;
  if v_target_role = 'creator' then raise exception 'Нельзя изменить роль создателя'; end if;
  if p_role not in ('admin','moderator','vip','user') then raise exception 'Недопустимая роль'; end if;
  if v_my_role = 'creator' then
    if p_role = 'vip' then
      update public.profiles set role = p_role, vip_until = now() + interval '30 days' where id = p_user;
    else
      update public.profiles set role = p_role where id = p_user;
    end if;
  elsif v_my_role = 'admin' and p_role in ('moderator','vip','user') then
    if p_role = 'vip' then
      update public.profiles set role = p_role, vip_until = now() + interval '30 days' where id = p_user;
    else
      update public.profiles set role = p_role where id = p_user;
    end if;
  else
    raise exception 'Недостаточно прав для выдачи роли %', p_role;
  end if;
  -- Модератору ставим 🔰 (если эмодзи ещё не выбрано).
  if p_role = 'moderator' then
    update public.profiles set name_emoji = '🔰' where id = p_user and name_emoji is null;
  end if;
end; $$;

-- 3) Реплаи в админ-чате: ссылка на сообщение, на которое отвечают.
alter table public.admin_chat add column if not exists reply_to uuid references public.admin_chat(id) on delete set null;

-- send: с опциональным reply_to
drop function if exists public.admin_chat_send(text);
drop function if exists public.admin_chat_send(text, uuid);
create or replace function public.admin_chat_send(p_text text, p_reply_to uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_or_above() then raise exception 'forbidden'; end if;
  insert into public.admin_chat (sender_id, text, reply_to) values (auth.uid(), trim(p_text), p_reply_to);
end; $$;

-- list: + аватар отправителя и данные процитированного сообщения
drop function if exists public.admin_chat_list();
create or replace function public.admin_chat_list()
returns table(
  id uuid, sender_id uuid, display_name text, avatar_path text, text text, created_at timestamptz,
  reply_to uuid, reply_text text, reply_name text
)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_or_above() then raise exception 'forbidden'; end if;
  return query
    select ac.id, ac.sender_id, p.display_name, p.avatar_path, ac.text, ac.created_at,
           ac.reply_to, r.text as reply_text, rp.display_name as reply_name
    from public.admin_chat ac
    join public.profiles p on p.id = ac.sender_id
    left join public.admin_chat r on r.id = ac.reply_to
    left join public.profiles rp on rp.id = r.sender_id
    order by ac.created_at desc
    limit 100;
end; $$;

grant execute on function public.admin_chat_send(text, uuid) to authenticated;
grant execute on function public.admin_chat_list() to authenticated;
