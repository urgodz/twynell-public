-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 28 — Заявки в друзья в колокольчике + уведомления.                            ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

-- Все мои заявки в друзья (входящие + исходящие pending + последние accepted)
CREATE OR REPLACE FUNCTION public.list_my_friend_requests()
RETURNS TABLE(
  id uuid, kind text, -- incoming | outgoing | accepted
  other_id uuid, other_login text, other_display_name text,
  created_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
  -- Входящие pending
  SELECT f.id, 'incoming'::text, f.requester_id, p.username, p.display_name, f.created_at
  FROM public.friendships f JOIN public.profiles p ON p.id = f.requester_id
  WHERE f.addressee_id = auth.uid() AND f.status = 'pending'
  UNION ALL
  -- Исходящие pending
  SELECT f.id, 'outgoing'::text, f.addressee_id, p.username, p.display_name, f.created_at
  FROM public.friendships f JOIN public.profiles p ON p.id = f.addressee_id
  WHERE f.requester_id = auth.uid() AND f.status = 'pending'
  UNION ALL
  -- Недавно принятые (последние 10)
  (SELECT f.id, 'accepted'::text,
    CASE WHEN f.requester_id = auth.uid() THEN f.addressee_id ELSE f.requester_id END,
    p.username, p.display_name, f.created_at
  FROM public.friendships f JOIN public.profiles p ON p.id = 
    CASE WHEN f.requester_id = auth.uid() THEN f.addressee_id ELSE f.requester_id END
  WHERE f.status = 'accepted' AND (f.requester_id = auth.uid() OR f.addressee_id = auth.uid())
  ORDER BY f.created_at DESC LIMIT 10)
  ORDER BY created_at DESC;
END; $$;

GRANT EXECUTE ON FUNCTION public.list_my_friend_requests() TO authenticated;
