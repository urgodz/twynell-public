-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 21 — Реплаи во всех чатах + g5 только для модераторов+.                     ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

-- 1) reply_to в friend_messages
alter table public.friend_messages add column if not exists reply_to uuid references public.friend_messages(id) on delete set null;

-- 2) send_friend_msg с reply_to
drop function if exists public.send_friend_msg(uuid, text);
drop function if exists public.send_friend_msg(uuid, text, uuid);
create or replace function public.send_friend_msg(p_friend uuid, p_text text, p_reply_to uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_text is null or trim(p_text) = '' then raise exception 'пустое сообщение'; end if;
  if public.is_muted(auth.uid()) then raise exception 'Вы замучены и не можете отправлять сообщения'; end if;
  if not exists (select 1 from public.friendships where status = 'accepted'
    and ((requester_id = auth.uid() and addressee_id = p_friend)
      or (requester_id = p_friend and addressee_id = auth.uid()))) then
    raise exception 'не друзья';
  end if;
  insert into public.friend_messages (sender_id, friend_id, text, reply_to) values (auth.uid(), p_friend, trim(p_text), p_reply_to);
end; $$;

-- 3) get_friend_messages с reply_to + reply_text + reply_name
drop function if exists public.get_friend_messages(uuid);
create or replace function public.get_friend_messages(p_friend uuid)
returns table(
  id uuid, sender_id uuid, text text, created_at timestamptz,
  reply_to uuid, reply_text text, reply_name text
)
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.friendships where status = 'accepted'
    and ((requester_id = auth.uid() and addressee_id = p_friend)
      or (requester_id = p_friend and addressee_id = auth.uid()))) then
    raise exception 'не друзья';
  end if;
  return query
    select fm.id, fm.sender_id, fm.text, fm.created_at,
           fm.reply_to, r.text as reply_text, rp.display_name as reply_name
    from public.friend_messages fm
    left join public.friend_messages r on r.id = fm.reply_to
    left join public.profiles rp on rp.id = r.sender_id
    where (fm.sender_id = auth.uid() and fm.friend_id = p_friend)
       or (fm.sender_id = p_friend and fm.friend_id = auth.uid())
    order by fm.created_at desc
    limit 100;
end; $$;

grant execute on function public.send_friend_msg(uuid, text, uuid) to authenticated;
grant execute on function public.get_friend_messages(uuid) to authenticated;

-- 4) g5 (изумруд) — только moderator+
drop function if exists public.set_name_color(text);
create or replace function public.set_name_color(p_color text)
returns void language plpgsql security definer set search_path = public as $$
declare v_my_role text;
begin
  v_my_role := public.my_role();
  if v_my_role not in ('creator','admin','moderator','vip') then
    raise exception 'Только VIP+ могут менять цвет ника';
  end if;
  if p_color = 'dev' and v_my_role != 'creator' then
    raise exception 'dev-стиль доступен только создателю';
  end if;
  if p_color = 'g5' and v_my_role not in ('creator','admin','moderator') then
    raise exception 'Изумруд доступен только модераторам и выше';
  end if;
  update public.profiles set name_color = nullif(p_color, '') where id = auth.uid();
end; $$;

grant execute on function public.set_name_color(text) to authenticated;
