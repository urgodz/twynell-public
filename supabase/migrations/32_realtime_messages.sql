-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 32 — Включить Realtime для таблиц сообщений → мгновенная доставка             ║
-- ║ (раньше клиент тянул поллингом раз в 3–4с → сообщения приходили пачками).     ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'friend_messages') then
    alter publication supabase_realtime add table public.friend_messages;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversation_messages') then
    alter publication supabase_realtime add table public.conversation_messages;
  end if;
  -- read-receipts: чтобы галочка «прочитано» обновлялась мгновенно у собеседника
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_reads') then
    alter publication supabase_realtime add table public.chat_reads;
  end if;
end $$;
