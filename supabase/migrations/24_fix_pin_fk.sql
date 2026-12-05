-- Полный сброс и пересоздание pinned_messages без FK
DROP TABLE IF EXISTS public.pinned_messages CASCADE;

CREATE TABLE public.pinned_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL,
  message_text text NOT NULL,
  sender_name text NOT NULL,
  pinned_by uuid NOT NULL,
  pinned_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  highlight text
);

ALTER TABLE public.pinned_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY pinned_select ON public.pinned_messages FOR SELECT USING (true);

-- Функции закрепа
CREATE OR REPLACE FUNCTION public.pin_message(p_room_id uuid, p_text text, p_sender text, p_highlight text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_my_role text;
BEGIN
  v_my_role := public.my_role();
  IF v_my_role IN ('creator','admin','moderator') THEN
    INSERT INTO public.pinned_messages (room_id, message_text, sender_name, pinned_by, expires_at, highlight)
    VALUES (p_room_id, p_text, p_sender, auth.uid(), NULL, p_highlight);
  ELSIF v_my_role = 'vip' THEN
    IF p_highlight = 'red' THEN RAISE EXCEPTION 'VIP может выделять только золотым'; END IF;
    INSERT INTO public.pinned_messages (room_id, message_text, sender_name, pinned_by, expires_at, highlight)
    VALUES (p_room_id, p_text, p_sender, auth.uid(), now() + interval '30 minutes', coalesce(p_highlight, 'gold'));
  ELSE
    RAISE EXCEPTION 'Только VIP+ могут закреплять сообщения';
  END IF;
END; $$;

CREATE OR REPLACE FUNCTION public.unpin_message(p_pin_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_mod_or_above() THEN RAISE EXCEPTION 'forbidden'; END IF;
  DELETE FROM public.pinned_messages WHERE id = p_pin_id;
END; $$;

CREATE OR REPLACE FUNCTION public.get_pinned_messages(p_room_id uuid)
RETURNS TABLE(id uuid, message_text text, sender_name text, pinned_by uuid, pinned_at timestamptz, expires_at timestamptz, highlight text, pinner_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM public.pinned_messages WHERE expires_at IS NOT NULL AND expires_at <= now();
  RETURN QUERY
    SELECT pm.id, pm.message_text, pm.sender_name, pm.pinned_by, pm.pinned_at, pm.expires_at, pm.highlight, p.display_name
    FROM public.pinned_messages pm
    JOIN public.profiles p ON p.id = pm.pinned_by
    WHERE pm.room_id = p_room_id
    ORDER BY pm.pinned_at DESC;
END; $$;

GRANT EXECUTE ON FUNCTION public.pin_message(uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unpin_message(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_pinned_messages(uuid) TO authenticated;
