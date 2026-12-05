-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 26 — Беседы (групповые чаты): создание, приглашения (нужно принять), сообщения.║
-- ║ НЕ E2EE (много участников) — текст в БД под защитой RLS. Парный чат остаётся  ║
-- ║ E2EE отдельно. Доступ к данным — через SECURITY DEFINER RPC (без рекурсии RLS).║
-- ╚══════════════════════════════════════════════════════════════════════════╝

create table if not exists public.conversations (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  status          text not null default 'invited',  -- invited | member
  invited_by      uuid,
  created_at      timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index if not exists idx_conv_members_user on public.conversation_members(user_id, status);

create table if not exists public.conversation_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id       uuid not null references public.profiles(id) on delete cascade,
  text            text not null,
  reply_to        uuid,
  highlight       text,                              -- null | 'red' | 'gold'
  created_at      timestamptz not null default now()
);
create index if not exists idx_conv_msgs on public.conversation_messages(conversation_id, created_at desc);

alter table public.conversations         enable row level security;
alter table public.conversation_members  enable row level security;
alter table public.conversation_messages enable row level security;

-- Я полноправный участник беседы? (SECURITY DEFINER → не рекурсирует по RLS)
create or replace function public.is_conv_member(p_conv uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.conversation_members
                 where conversation_id = p_conv and user_id = auth.uid() and status = 'member');
$$;

-- RLS: читать беседу/сообщения может участник; свои строки членства — каждый (для приглашений).
drop policy if exists conv_select on public.conversations;
create policy conv_select on public.conversations for select using (public.is_conv_member(id) or created_by = auth.uid());
drop policy if exists conv_members_select on public.conversation_members;
create policy conv_members_select on public.conversation_members for select using (user_id = auth.uid() or public.is_conv_member(conversation_id));
drop policy if exists conv_msgs_select on public.conversation_messages;
create policy conv_msgs_select on public.conversation_messages for select using (public.is_conv_member(conversation_id));
-- Записи — только через RPC (SECURITY DEFINER), прямых insert/update-политик нет.

-- ════════════════════════ RPC ════════════════════════

-- Создать беседу и пригласить друзей (только друзей). Создатель сразу 'member'.
create or replace function public.create_conversation(p_title text, p_invitees uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_friend uuid;
begin
  if coalesce(trim(p_title), '') = '' then raise exception 'Нужно название беседы'; end if;
  insert into public.conversations (title, created_by) values (left(trim(p_title), 60), auth.uid()) returning id into v_id;
  insert into public.conversation_members (conversation_id, user_id, status, invited_by)
    values (v_id, auth.uid(), 'member', auth.uid());
  foreach v_friend in array coalesce(p_invitees, '{}') loop
    if public.are_friends(auth.uid(), v_friend) and v_friend <> auth.uid() then
      insert into public.conversation_members (conversation_id, user_id, status, invited_by)
        values (v_id, v_friend, 'invited', auth.uid())
        on conflict (conversation_id, user_id) do nothing;
    end if;
  end loop;
  return v_id;
end; $$;

-- Пригласить ещё друга (только участник; только друга).
create or replace function public.invite_to_conversation(p_conv uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_conv_member(p_conv) then raise exception 'Вы не участник беседы'; end if;
  if not public.are_friends(auth.uid(), p_user) then raise exception 'Можно приглашать только друзей'; end if;
  insert into public.conversation_members (conversation_id, user_id, status, invited_by)
    values (p_conv, p_user, 'invited', auth.uid())
    on conflict (conversation_id, user_id) do nothing;
end; $$;

-- Принять/отклонить приглашение.
create or replace function public.respond_conversation_invite(p_conv uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_accept then
    update public.conversation_members set status = 'member'
      where conversation_id = p_conv and user_id = auth.uid() and status = 'invited';
  else
    delete from public.conversation_members
      where conversation_id = p_conv and user_id = auth.uid() and status = 'invited';
  end if;
end; $$;

-- Выйти из беседы.
create or replace function public.leave_conversation(p_conv uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.conversation_members where conversation_id = p_conv and user_id = auth.uid();
end; $$;

-- Мои беседы (где я участник) + последнее сообщение.
create or replace function public.list_conversations()
returns table(id uuid, title text, member_count bigint, last_text text, last_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  return query
    select c.id, c.title,
           (select count(*) from public.conversation_members m where m.conversation_id = c.id and m.status = 'member'),
           (select cm.text from public.conversation_messages cm where cm.conversation_id = c.id order by cm.created_at desc limit 1),
           (select cm.created_at from public.conversation_messages cm where cm.conversation_id = c.id order by cm.created_at desc limit 1)
    from public.conversations c
    join public.conversation_members me on me.conversation_id = c.id and me.user_id = auth.uid() and me.status = 'member'
    order by 5 desc nulls last;
end; $$;

-- Мои входящие приглашения (для колокольчика).
create or replace function public.list_conversation_invites()
returns table(conversation_id uuid, title text, inviter_name text, created_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  return query
    select c.id, c.title, p.display_name, m.created_at
    from public.conversation_members m
    join public.conversations c on c.id = m.conversation_id
    left join public.profiles p on p.id = m.invited_by
    where m.user_id = auth.uid() and m.status = 'invited'
    order by m.created_at desc;
end; $$;

-- Сообщения беседы (только участник) + автор (имя/аватар/цвет/роль).
create or replace function public.get_conversation_messages(p_conv uuid)
returns table(
  id uuid, sender_id uuid, display_name text, avatar_path text, name_color text, role text,
  text text, reply_to uuid, reply_text text, reply_name text, highlight text, created_at timestamptz
)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_conv_member(p_conv) then raise exception 'Вы не участник беседы'; end if;
  return query
    select cm.id, cm.sender_id, p.display_name, p.avatar_path, p.name_color, p.role,
           cm.text, cm.reply_to, r.text, rp.display_name, cm.highlight, cm.created_at
    from public.conversation_messages cm
    join public.profiles p on p.id = cm.sender_id
    left join public.conversation_messages r on r.id = cm.reply_to
    left join public.profiles rp on rp.id = r.sender_id
    where cm.conversation_id = p_conv
    order by cm.created_at asc
    limit 300;
end; $$;

-- Отправить сообщение в беседу (только участник).
create or replace function public.send_conversation_msg(p_conv uuid, p_text text, p_reply_to uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_conv_member(p_conv) then raise exception 'Вы не участник беседы'; end if;
  if coalesce(trim(p_text), '') = '' then return; end if;
  insert into public.conversation_messages (conversation_id, sender_id, text, reply_to)
    values (p_conv, auth.uid(), left(p_text, 4000), p_reply_to);
end; $$;

grant execute on function public.is_conv_member(uuid) to authenticated;
grant execute on function public.create_conversation(text, uuid[]) to authenticated;
grant execute on function public.invite_to_conversation(uuid, uuid) to authenticated;
grant execute on function public.respond_conversation_invite(uuid, boolean) to authenticated;
grant execute on function public.leave_conversation(uuid) to authenticated;
grant execute on function public.list_conversations() to authenticated;
grant execute on function public.list_conversation_invites() to authenticated;
grant execute on function public.get_conversation_messages(uuid) to authenticated;
grant execute on function public.send_conversation_msg(uuid, text, uuid) to authenticated;
