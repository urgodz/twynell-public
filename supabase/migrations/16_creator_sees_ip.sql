-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 16 — consent_ip / consent_at в admin_list_users ТОЛЬКО для создателя.       ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

drop function if exists public.admin_list_users();
create or replace function public.admin_list_users()
returns table(
  id uuid, username text, display_name text, email text,
  name_emoji text, banned boolean, is_creator boolean,
  role text, banned_until timestamptz, vip_until timestamptz,
  muted_until timestamptz, consent_ip text, consent_at timestamptz
)
language plpgsql security definer set search_path = public as $$
declare v_creator boolean := public.is_creator_now();
begin
  if not public.is_mod_or_above() then raise exception 'forbidden'; end if;
  return query
    select p.id, p.username, p.display_name,
           case when auth.uid() = p.id or public.is_admin_or_above() then p.email else null end,
           p.name_emoji, (p.banned_until is not null and p.banned_until > now()) as banned,
           (p.role = 'creator') as is_creator,
           p.role, p.banned_until, p.vip_until, p.muted_until,
           -- IP и дату согласия видит ТОЛЬКО создатель
           case when v_creator then p.consent_ip else null end,
           case when v_creator then p.consent_at else null end
    from public.profiles p order by p.created_at;
end; $$;
grant execute on function public.admin_list_users() to authenticated;
