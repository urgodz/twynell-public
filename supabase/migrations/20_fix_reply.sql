-- Фикс реплаев: пересоздаём admin_chat_send и admin_chat_list с правильными полями

-- Старые версии — удалить
DROP FUNCTION IF EXISTS public.admin_chat_send(text);
DROP FUNCTION IF EXISTS public.admin_chat_send(text, uuid);
DROP FUNCTION IF EXISTS public.admin_chat_list();

-- admin_chat_send: с reply_to + проверка мута
CREATE OR REPLACE FUNCTION public.admin_chat_send(p_text text, p_reply_to uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_mod_or_above() THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF public.is_muted(auth.uid()) THEN RAISE EXCEPTION 'Вы замучены и не можете писать в чат'; END IF;
  INSERT INTO public.admin_chat (sender_id, text, reply_to) VALUES (auth.uid(), trim(p_text), p_reply_to);
END; $$;

-- admin_chat_list: с reply_to, reply_text, reply_name, avatar_path
CREATE OR REPLACE FUNCTION public.admin_chat_list()
RETURNS TABLE(
  id uuid, sender_id uuid, display_name text, avatar_path text, text text, created_at timestamptz,
  reply_to uuid, reply_text text, reply_name text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_mod_or_above() THEN RAISE EXCEPTION 'forbidden'; END IF;
  RETURN QUERY
    SELECT ac.id, ac.sender_id, p.display_name, p.avatar_path, ac.text, ac.created_at,
           ac.reply_to, r.text AS reply_text, rp.display_name AS reply_name
    FROM public.admin_chat ac
    JOIN public.profiles p ON p.id = ac.sender_id
    LEFT JOIN public.admin_chat r ON r.id = ac.reply_to
    LEFT JOIN public.profiles rp ON rp.id = r.sender_id
    ORDER BY ac.created_at DESC
    LIMIT 100;
END; $$;

GRANT EXECUTE ON FUNCTION public.admin_chat_send(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_chat_list() TO authenticated;
