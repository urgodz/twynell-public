-- ╔══ Twynell: Чат с друзьями ══╗
-- Запустите в Supabase → SQL Editor.

-- Сообщения между друзьями (простой текст, без E2EE — можно добавить позже)
create table if not exists public.friend_messages (
  id         uuid primary key default gen_random_uuid(),
  sender_id  uuid not null references public.profiles(id) on delete cascade,
  friend_id  uuid not null references public.profiles(id) on delete cascade,
  text       text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_fm_pair on public.friend_messages(
  least(sender_id, friend_id), greatest(sender_id, friend_id), created_at desc
);

alter table public.friend_messages enable row level security;
create policy fm_select on public.friend_messages for select using (
  auth.uid() in (sender_id, friend_id)
);
create policy fm_insert on public.friend_messages for insert with check (
  auth.uid() = sender_id and auth.uid() <> friend_id
  and exists (select 1 from public.friendships where status = 'accepted'
    and ((requester_id = sender_id and addressee_id = friend_id)
      or (requester_id = friend_id and addressee_id = sender_id)))
);

-- Список друзей с последним сообщением
create or replace function public.list_friend_chats()
returns table(friend_id uuid, display_name text, username text, last_msg text, last_ts timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with my_friends as (
    select case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end as fid
    from public.friendships f where f.status = 'accepted'
    and (f.requester_id = auth.uid() or f.addressee_id = auth.uid())
  ),
  last_msgs as (
    select distinct on (least(fm.sender_id, fm.friend_id), greatest(fm.sender_id, fm.friend_id))
      case when fm.sender_id = auth.uid() then fm.friend_id else fm.sender_id end as fid,
      fm.text, fm.created_at
    from public.friend_messages fm
    where auth.uid() in (fm.sender_id, fm.friend_id)
    order by least(fm.sender_id, fm.friend_id), greatest(fm.sender_id, fm.friend_id), fm.created_at desc
  )
  select mf.fid, p.display_name, p.username, lm.text, lm.created_at
  from my_friends mf
  join public.profiles p on p.id = mf.fid
  left join last_msgs lm on lm.fid = mf.fid
  order by coalesce(lm.created_at, '2000-01-01'::timestamptz) desc;
end; $$;

-- Отправить сообщение другу
create or replace function public.send_friend_msg(p_friend uuid, p_text text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_text is null or trim(p_text) = '' then raise exception 'пустое сообщение'; end if;
  if not exists (select 1 from public.friendships where status = 'accepted'
    and ((requester_id = auth.uid() and addressee_id = p_friend)
      or (requester_id = p_friend and addressee_id = auth.uid()))) then
    raise exception 'не друзья';
  end if;
  insert into public.friend_messages (sender_id, friend_id, text) values (auth.uid(), p_friend, trim(p_text));
end; $$;

-- Список сообщений с конкретным другом
create or replace function public.get_friend_messages(p_friend uuid)
returns table(id uuid, sender_id uuid, text text, created_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.friendships where status = 'accepted'
    and ((requester_id = auth.uid() and addressee_id = p_friend)
      or (requester_id = p_friend and addressee_id = auth.uid()))) then
    raise exception 'не друзья';
  end if;
  return query
    select fm.id, fm.sender_id, fm.text, fm.created_at
    from public.friend_messages fm
    where (fm.sender_id = auth.uid() and fm.friend_id = p_friend)
       or (fm.sender_id = p_friend and fm.friend_id = auth.uid())
    order by fm.created_at desc
    limit 100;
end; $$;

-- realtime
alter publication supabase_realtime add table public.friend_messages;
