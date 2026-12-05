-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 33 — Отправка сообщения = чат прочитан (триггер на ВСЕ таблицы сообщений).    ║
-- ║ Тогда ОТВЕТ собеседника автоматически проставляет ✓✓ исходному отправителю,   ║
-- ║ независимо от его клиента/версии. Покрывает и парный чат (прямой insert).     ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

create or replace function public.mark_sender_read()
returns trigger language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if tg_table_name = 'messages' then k := 'couple:' || new.couple_id;
  elsif tg_table_name = 'friend_messages' then k := 'friend:' || new.friend_id;  -- отправитель прочитал чат с получателем
  elsif tg_table_name = 'conversation_messages' then k := 'conv:' || new.conversation_id;
  else return new;
  end if;
  insert into public.chat_reads (user_id, chat_key, last_read_at)
  values (new.sender_id, k, now())
  on conflict (user_id, chat_key) do update set last_read_at = now();
  return new;
end; $$;

drop trigger if exists trg_mark_read_messages on public.messages;
create trigger trg_mark_read_messages after insert on public.messages
  for each row execute function public.mark_sender_read();

drop trigger if exists trg_mark_read_friend on public.friend_messages;
create trigger trg_mark_read_friend after insert on public.friend_messages
  for each row execute function public.mark_sender_read();

drop trigger if exists trg_mark_read_conv on public.conversation_messages;
create trigger trg_mark_read_conv after insert on public.conversation_messages
  for each row execute function public.mark_sender_read();
