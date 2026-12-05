-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 15 — get_my_session(): профиль + пара + партнёр + настроение ОДНИМ запросом.║
-- ║ Раньше вход делал 4 последовательных round-trip'а (профиль→пара→партнёр→    ║
-- ║ настроение) — на каждый ~0.3 с латентности. Теперь один RPC.               ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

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
    select jsonb_build_object(
             'id', pr.id, 'display_name', pr.display_name,
             'emoji', m.emoji, 'label', m.label)
      into partner
      from public.profiles pr
      left join public.moods m on m.user_id = pr.id
      where pr.couple_id = p.couple_id and pr.id <> me
      limit 1;
    couple_json := jsonb_build_object(
      'id', c.id, 'invite_code', c.invite_code, 'kdf_salt', c.kdf_salt,
      'relationship_start_date', c.relationship_start_date, 'partner', partner);
  end if;

  return jsonb_build_object(
    'profile', jsonb_build_object(
      'id', p.id, 'email', p.email, 'display_name', p.display_name,
      'username', p.username, 'is_creator', p.is_creator, 'name_emoji', p.name_emoji,
      'role', p.role, 'banned', (p.banned or (p.banned_until is not null and p.banned_until > now())),
      'avatar_path', p.avatar_path, 'bio', p.bio, 'socials', p.socials),
    'couple', couple_json
  );
end; $$;
grant execute on function public.get_my_session() to authenticated;
