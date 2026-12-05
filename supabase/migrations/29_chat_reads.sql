-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 29 — Непрочитанные сообщения + read-receipts (1/2 галочки).                  ║
-- ║ chat_key: 'couple:<id>' | 'friend:<other_id>' | 'conv:<id>'.                 ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

create table if not exists public.chat_reads (
  user_id      uuid not null references public.profiles(id) on delete cascade,
  chat_key     text not null,
  last_read_at timestamptz not null default now(),
  primary key (user_id, chat_key)
);
alter table public.chat_reads enable row level security;
-- читать можно любые (для галочек «прочитано» нужен last_read собеседника), писать — только своё
drop policy if exists chat_reads_select on public.chat_reads;
create policy chat_reads_select on public.chat_reads for select using (true);
drop policy if exists chat_reads_write on public.chat_reads;
create policy chat_reads_write on public.chat_reads for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.mark_chat_read(p_key text)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.chat_reads (user_id, chat_key, last_read_at) values (auth.uid(), p_key, now())
  on conflict (user_id, chat_key) do update set last_read_at = now();
end; $$;
grant execute on function public.mark_chat_read(text) to authenticated;

-- Сводка непрочитанных по всем моим чатам.
create or replace function public.unread_counts()
returns table(chat_key text, n bigint)
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  return query
  select 'couple:' || p.couple_id, count(*)
    from public.profiles p
    join public.messages m on m.couple_id = p.couple_id and m.sender_id <> me
    left join public.chat_reads r on r.user_id = me and r.chat_key = 'couple:' || p.couple_id
    where p.id = me and p.couple_id is not null
      and m.created_at > coalesce(r.last_read_at, to_timestamp(0))
    group by p.couple_id
  union all
  select 'friend:' || fm.sender_id, count(*)
    from public.friend_messages fm
    left join public.chat_reads r on r.user_id = me and r.chat_key = 'friend:' || fm.sender_id
    where fm.friend_id = me and fm.sender_id <> me
      and fm.created_at > coalesce(r.last_read_at, to_timestamp(0))
    group by fm.sender_id
  union all
  select 'conv:' || cm.conversation_id, count(*)
    from public.conversation_messages cm
    join public.conversation_members mem on mem.conversation_id = cm.conversation_id and mem.user_id = me and mem.status = 'member'
    left join public.chat_reads r on r.user_id = me and r.chat_key = 'conv:' || cm.conversation_id
    where cm.sender_id <> me
      and cm.created_at > coalesce(r.last_read_at, to_timestamp(0))
    group by cm.conversation_id;
end; $$;
grant execute on function public.unread_counts() to authenticated;

-- Когда собеседник в last раз читал ЭТОТ чат (для галочки «прочитано»).
-- Поддерживаются ключи 'friend:<other>' и 'couple:<id>'.
create or replace function public.chat_peer_read(p_key text)
returns timestamptz language plpgsql security definer set search_path = public stable as $$
declare me uuid := auth.uid(); v_peer uuid; v_peer_key text; v_couple uuid;
begin
  if p_key like 'friend:%' then
    v_peer := substring(p_key from 8)::uuid;
    v_peer_key := 'friend:' || me;             -- собеседник читал чат СО МНОЙ
  elsif p_key like 'couple:%' then
    v_couple := substring(p_key from 8)::uuid;
    select id into v_peer from public.profiles where couple_id = v_couple and id <> me limit 1;
    v_peer_key := p_key;
  else
    return null;
  end if;
  return (select last_read_at from public.chat_reads where user_id = v_peer and chat_key = v_peer_key);
end; $$;
grant execute on function public.chat_peer_read(text) to authenticated;
