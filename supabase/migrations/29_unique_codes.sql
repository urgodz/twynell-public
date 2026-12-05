-- Проверка: занят ли код комнаты другим хостом? (md5 вместо pgcrypto)
CREATE OR REPLACE FUNCTION public.is_room_code_taken(p_code text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM public.rooms WHERE code_hash = md5(p_code) AND owner_id <> auth.uid());
$$;

-- Заодно чиним set_room_code и request_room_join — используем md5 вместо crypt
CREATE OR REPLACE FUNCTION public.set_room_code(p_code text, p_allow_direct boolean default false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.rooms (owner_id, code_hash, allow_direct, updated_at)
  VALUES (auth.uid(), md5(p_code), coalesce(p_allow_direct, false), now())
  ON CONFLICT (owner_id) DO UPDATE
    SET code_hash = excluded.code_hash, allow_direct = excluded.allow_direct, updated_at = now();
END; $$;

CREATE OR REPLACE FUNCTION public.request_room_join(p_owner uuid, p_code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_hash text; v_req uuid;
BEGIN
  IF public.is_banned(auth.uid()) THEN RAISE EXCEPTION 'Аккаунт заблокирован'; END IF;
  IF NOT public.are_friends(auth.uid(), p_owner) THEN RAISE EXCEPTION 'not a friend of host'; END IF;
  SELECT code_hash INTO v_hash FROM public.rooms WHERE owner_id = p_owner;
  IF v_hash IS NULL OR v_hash <> md5(p_code) THEN RAISE EXCEPTION 'wrong code'; END IF;
  INSERT INTO public.room_requests (owner_id, requester_id, status)
  VALUES (p_owner, auth.uid(), 'pending')
  ON CONFLICT (owner_id, requester_id) DO UPDATE SET status = 'pending', created_at = now()
  RETURNING id INTO v_req;
  RETURN v_req;
END; $$;

GRANT EXECUTE ON FUNCTION public.is_room_code_taken(text) TO authenticated;
