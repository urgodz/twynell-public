-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 27 — Выделение цветом САМОГО сообщения (отдельно от закрепа), в чатах 3+.     ║
-- ║ admin/creator/moderator — красный или золотой; VIP — только золотой.          ║
-- ║ Закрепление (pin) остаётся отдельной функцией без цвета.                     ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

-- Право на выделение по роли (null-цвет = снять выделение, разрешено тем же).
create or replace function public.can_highlight(p_color text)
returns boolean language sql security definer set search_path = public stable as $$
  select case
    when public.my_role() in ('creator', 'admin', 'moderator') then true
    when public.my_role() = 'vip' and p_color is distinct from 'red' then true
    else false
  end;
$$;
grant execute on function public.can_highlight(text) to authenticated;

-- ── Админ-чат ──
alter table public.admin_chat add column if not exists highlight text;

drop function if exists public.admin_chat_list();
create or replace function public.admin_chat_list()
returns table(
  id uuid, sender_id uuid, display_name text, avatar_path text, text text, created_at timestamptz,
  reply_to uuid, reply_text text, reply_name text, highlight text
)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_mod_or_above() then raise exception 'forbidden'; end if;
  return query
    select ac.id, ac.sender_id, p.display_name, p.avatar_path, ac.text, ac.created_at,
           ac.reply_to, r.text, rp.display_name, ac.highlight
    from public.admin_chat ac
    join public.profiles p on p.id = ac.sender_id
    left join public.admin_chat r on r.id = ac.reply_to
    left join public.profiles rp on rp.id = r.sender_id
    order by ac.created_at desc
    limit 100;
end; $$;
grant execute on function public.admin_chat_list() to authenticated;

create or replace function public.set_admin_msg_highlight(p_msg uuid, p_color text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_color is not null and p_color not in ('red', 'gold') then raise exception 'Недопустимый цвет'; end if;
  if not public.can_highlight(p_color) then raise exception 'Нет прав на это выделение'; end if;
  update public.admin_chat set highlight = p_color where id = p_msg;
end; $$;
grant execute on function public.set_admin_msg_highlight(uuid, text) to authenticated;

-- ── Беседы (колонка highlight уже есть из миграции 26) ──
create or replace function public.set_conv_msg_highlight(p_msg uuid, p_color text)
returns void language plpgsql security definer set search_path = public as $$
declare v_conv uuid;
begin
  if p_color is not null and p_color not in ('red', 'gold') then raise exception 'Недопустимый цвет'; end if;
  select conversation_id into v_conv from public.conversation_messages where id = p_msg;
  if v_conv is null then raise exception 'Сообщение не найдено'; end if;
  if not public.is_conv_member(v_conv) then raise exception 'Вы не участник беседы'; end if;
  if not public.can_highlight(p_color) then raise exception 'Нет прав на это выделение'; end if;
  update public.conversation_messages set highlight = p_color where id = p_msg;
end; $$;
grant execute on function public.set_conv_msg_highlight(uuid, text) to authenticated;
