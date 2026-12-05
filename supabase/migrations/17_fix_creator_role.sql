-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 17 — Чиним рассинхрон «создателя».                                          ║
-- ║                                                                            ║
-- ║ Причина бага: исторически у создателя выставлен СТАРЫЙ флаг is_creator=true,║
-- ║ а НОВАЯ роль role='creator' (миграция 09) присваивалась только аккаунту с   ║
-- ║ именем 'god'. Все проверки «создатель?» (is_creator_now / my_role) смотрят  ║
-- ║ на role, поэтому реального создателя они не признают: отсюда «эмодзи только ║
-- ║ создателю», ограничение бана 180 дн., невозможность выдать админку и т.д.   ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

-- 1) Синхронизация: у кого стоит флаг is_creator — тому и роль 'creator'.
--    (Флаг is_creator в этом приложении выставлен только настоящему создателю.)
update public.profiles set role = 'creator' where is_creator = true and role <> 'creator';

-- 2) Надёжная проверка эмодзи: создатель определяется по роли ИЛИ флагу is_creator.
--    Ставить эксклюзивные эмодзи (👑⭐💎🎀⚡) может только создатель;
--    другому юзеру эмодзи — admin+/создатель; себе — любой VIP+.
create or replace function public.admin_set_emoji(p_user uuid, p_emoji text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_is_creator boolean := coalesce((select is_creator or role = 'creator' from public.profiles where id = auth.uid()), false);
  v_my_role text := public.my_role();
  v_creator_emoji text[] := array['👑','⭐','💎','🎀','⚡'];
begin
  if p_emoji = any(v_creator_emoji) and not v_is_creator then
    raise exception 'Эти эмодзи может выдавать только создатель';
  end if;
  if p_user <> auth.uid() then
    if not (v_is_creator or v_my_role in ('creator','admin')) then raise exception 'forbidden'; end if;
  else
    if not (v_is_creator or v_my_role in ('creator','admin','moderator','vip')) then raise exception 'forbidden'; end if;
  end if;
  update public.profiles set name_emoji = nullif(p_emoji, '') where id = p_user;
end; $$;
grant execute on function public.admin_set_emoji(uuid, text) to authenticated;
