-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 25 — ФИКС реальной причины «чат не работает»: get_pinned_messages падал с    ║
-- ║ 42702 "column reference expires_at is ambiguous" — имя OUT-параметра         ║
-- ║ expires_at конфликтовало с колонкой таблицы в DELETE. Квалифицируем колонку  ║
-- ║ именем таблицы. (FK/RLS из прошлых коммитов были ни при чём.)               ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

create or replace function public.get_pinned_messages(p_room_id uuid)
returns table(
  id uuid, message_text text, sender_name text, pinned_by uuid,
  pinned_at timestamptz, expires_at timestamptz, highlight text, pinner_name text
)
language plpgsql security definer set search_path = public as $$
begin
  -- Квалифицируем именем таблицы → нет конфликта с одноимённым OUT-параметром.
  delete from public.pinned_messages
   where public.pinned_messages.expires_at is not null
     and public.pinned_messages.expires_at <= now();
  return query
    select pm.id, pm.message_text, pm.sender_name, pm.pinned_by,
           pm.pinned_at, pm.expires_at, pm.highlight, p.display_name
    from public.pinned_messages pm
    join public.profiles p on p.id = pm.pinned_by
    where pm.room_id = p_room_id
    order by pm.pinned_at desc;
end; $$;
grant execute on function public.get_pinned_messages(uuid) to authenticated;
