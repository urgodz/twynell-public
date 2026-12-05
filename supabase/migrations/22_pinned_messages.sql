-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 22 — Закреп и выделение сообщений в чатах.                                   ║
-- ║ Админ: закреп навсегда, выделение красным. VIP: закреп 30 мин, выделение    ║
-- ║ золотым. Только в чатах 3+ человек (просмотр).                               ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

-- Таблица закрепов сообщений в комнатах
create table if not exists public.pinned_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null, -- хост комнаты (или спец-UUID для админ-чата)
  message_text text not null,
  sender_name text not null,
  pinned_by uuid not null references public.profiles(id) on delete cascade,
  pinned_at timestamptz not null default now(),
  expires_at timestamptz, -- null = навсегда
  highlight text -- null / 'red' / 'gold'
);

alter table public.pinned_messages enable row level security;

-- Видеть закрепы могут все авторизованные (админ-чат и комнаты)
drop policy if exists pinned_select on public.pinned_messages;
create policy pinned_select on public.pinned_messages for select using (true);

-- Закрепить может только модератор+ или VIP (с ограничением)
create or replace function public.pin_message(
  p_room_id uuid, p_text text, p_sender text, p_highlight text default null
)
returns void language plpgsql security definer set search_path = public as $$
declare v_my_role text;
begin
  v_my_role := public.my_role();
  if v_my_role in ('creator','admin') then
    -- Админ/создатель: навсегда, любой цвет
    insert into public.pinned_messages (room_id, message_text, sender_name, pinned_by, expires_at, highlight)
    values (p_room_id, p_text, p_sender, auth.uid(), null, p_highlight);
  elsif v_my_role = 'moderator' then
    -- Модератор: навсегда, любой цвет
    insert into public.pinned_messages (room_id, message_text, sender_name, pinned_by, expires_at, highlight)
    values (p_room_id, p_text, p_sender, auth.uid(), null, p_highlight);
  elsif v_my_role = 'vip' then
    -- VIP: 30 минут, только gold
    if p_highlight = 'red' then raise exception 'VIP может выделять только золотым'; end if;
    insert into public.pinned_messages (room_id, message_text, sender_name, pinned_by, expires_at, highlight)
    values (p_room_id, p_text, p_sender, auth.uid(), now() + interval '30 minutes', coalesce(p_highlight, 'gold'));
  else
    raise exception 'Только VIP+ могут закреплять сообщения';
  end if;
end; $$;

-- Открепить
create or replace function public.unpin_message(p_pin_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_or_above() then raise exception 'forbidden'; end if;
  delete from public.pinned_messages where id = p_pin_id;
end; $$;

-- Список закрепов для комнаты
create or replace function public.get_pinned_messages(p_room_id uuid)
returns table(
  id uuid, message_text text, sender_name text, pinned_by uuid,
  pinned_at timestamptz, expires_at timestamptz, highlight text,
  pinner_name text
)
language plpgsql security definer set search_path = public as $$
begin
  -- Удаляем истёкшие
  delete from public.pinned_messages where expires_at is not null and expires_at <= now();
  return query
    select pm.id, pm.message_text, pm.sender_name, pm.pinned_by,
           pm.pinned_at, pm.expires_at, pm.highlight,
           p.display_name as pinner_name
    from public.pinned_messages pm
    join public.profiles p on p.id = pm.pinned_by
    where pm.room_id = p_room_id
    order by pm.pinned_at desc;
end; $$;

grant execute on function public.pin_message(uuid, text, text, text) to authenticated;
grant execute on function public.unpin_message(uuid) to authenticated;
grant execute on function public.get_pinned_messages(uuid) to authenticated;
