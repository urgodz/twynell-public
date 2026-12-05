-- ╔══ Панель создателя: эмодзи к нику, баны ══╗
-- Запустите в Supabase → SQL Editor (после 02_usernames.sql).

alter table public.profiles add column if not exists name_emoji text;
alter table public.profiles add column if not exists banned boolean not null default false;

-- Я — создатель? (security definer, чтобы использовать в политиках/проверках)
create or replace function public.is_creator_now()
returns boolean language sql security definer set search_path = public stable as $$
  select coalesce((select is_creator from public.profiles where id = auth.uid()), false);
$$;

create or replace function public.is_banned(p_user uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select coalesce((select banned from public.profiles where id = p_user), false);
$$;

-- Создатель видит всех пользователей.
create or replace function public.admin_list_users()
returns table(id uuid, username text, display_name text, email text, name_emoji text, banned boolean, is_creator boolean)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_creator_now() then raise exception 'forbidden'; end if;
  return query select p.id, p.username, p.display_name, p.email, p.name_emoji, p.banned, p.is_creator
               from public.profiles p order by p.created_at;
end; $$;

-- Создатель ставит эмодзи к нику пользователя (или очищает: пустая строка → null).
create or replace function public.admin_set_emoji(p_user uuid, p_emoji text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_creator_now() then raise exception 'forbidden'; end if;
  update public.profiles set name_emoji = nullif(p_emoji, '') where id = p_user;
end; $$;

-- Создатель банит/разбанивает (себя нельзя).
create or replace function public.admin_set_ban(p_user uuid, p_banned boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_creator_now() then raise exception 'forbidden'; end if;
  if p_user = auth.uid() then raise exception 'cannot ban yourself'; end if;
  update public.profiles set banned = p_banned where id = p_user;
end; $$;

-- Забаненный не может проситься в комнаты.
create or replace function public.request_room_join(p_owner uuid, p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_hash text; v_req uuid;
begin
  if public.is_banned(auth.uid()) then raise exception 'Аккаунт заблокирован'; end if;
  if not public.are_friends(auth.uid(), p_owner) then raise exception 'not a friend of host'; end if;
  select code_hash into v_hash from public.rooms where owner_id = p_owner;
  if v_hash is null or crypt(p_code, v_hash) <> v_hash then raise exception 'wrong code'; end if;
  insert into public.room_requests (owner_id, requester_id, status)
  values (p_owner, auth.uid(), 'pending')
  on conflict (owner_id, requester_id) do update set status = 'pending', created_at = now()
  returning id into v_req;
  return v_req;
end; $$;
