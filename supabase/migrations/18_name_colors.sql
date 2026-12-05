-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 18 — Градиентные ники для ролей ВЫШЕ VIP (moderator/admin/creator).         ║
-- ║ g1..g5 — общие градиенты; 'dev' (розово-красный) — только создатель.        ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

alter table public.profiles add column if not exists name_color text;

create or replace function public.set_name_color(p_color text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.my_role();
  v_is_creator boolean := coalesce((select is_creator or role = 'creator' from public.profiles where id = auth.uid()), false);
begin
  if p_color is not null and p_color <> '' then
    if not (v_is_creator or v_role in ('moderator', 'admin', 'creator')) then
      raise exception 'Цветной ник доступен модераторам и выше';
    end if;
    if p_color = 'dev' and not v_is_creator then
      raise exception 'Этот цвет зарезервирован для создателя';
    end if;
    if p_color not in ('g1', 'g2', 'g3', 'g4', 'g5', 'dev') then
      raise exception 'Недопустимый цвет';
    end if;
  end if;
  update public.profiles set name_color = nullif(p_color, '') where id = auth.uid();
end; $$;
grant execute on function public.set_name_color(text) to authenticated;

-- get_my_session: + name_color
create or replace function public.get_my_session()
returns jsonb
language plpgsql security definer set search_path = public stable as $$
declare
  me uuid := auth.uid();
  p public.profiles;
  c public.couples;
  partner jsonb := null;
  couple_json jsonb := null;
begin
  if me is null then return null; end if;
  select * into p from public.profiles where id = me;
  if not found then return null; end if;
  if p.couple_id is not null then
    select * into c from public.couples where id = p.couple_id;
    select jsonb_build_object('id', pr.id, 'display_name', pr.display_name, 'emoji', m.emoji, 'label', m.label)
      into partner
      from public.profiles pr left join public.moods m on m.user_id = pr.id
      where pr.couple_id = p.couple_id and pr.id <> me limit 1;
    couple_json := jsonb_build_object(
      'id', c.id, 'invite_code', c.invite_code, 'kdf_salt', c.kdf_salt,
      'relationship_start_date', c.relationship_start_date, 'partner', partner);
  end if;
  return jsonb_build_object(
    'profile', jsonb_build_object(
      'id', p.id, 'email', p.email, 'display_name', p.display_name,
      'username', p.username, 'is_creator', p.is_creator, 'name_emoji', p.name_emoji,
      'name_color', p.name_color,
      'role', p.role, 'banned', (p.banned or (p.banned_until is not null and p.banned_until > now())),
      'avatar_path', p.avatar_path, 'bio', p.bio, 'socials', p.socials),
    'couple', couple_json);
end; $$;
grant execute on function public.get_my_session() to authenticated;

-- get_public_profile: + name_color
drop function if exists public.get_public_profile(text);
create or replace function public.get_public_profile(p_login text)
returns table(
  id uuid, username text, display_name text, name_emoji text, name_color text,
  avatar_path text, bio text, socials jsonb, role text
)
language sql security definer set search_path = public stable as $$
  select id, username, display_name, name_emoji, name_color, avatar_path, bio, socials, role
  from public.profiles
  where lower(username) = lower(p_login) or lower(display_name) = lower(p_login)
  limit 1;
$$;
grant execute on function public.get_public_profile(text) to anon, authenticated;
