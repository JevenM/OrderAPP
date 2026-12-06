-- ============================================================
-- 数据库级情侣对隔离（需要 Supabase Auth 匿名登录）
-- 前置：Supabase 控制台 → Authentication → Providers → Anonymous Sign-Ins 打开
-- 执行后：所有用户需重新用邀请码登录一次（旧 localStorage 会话没有 Auth JWT）
-- ============================================================


BEGIN;

CREATE TABLE IF NOT EXISTS public.app_identities (
  auth_uid uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  subject text NOT NULL,
  role text NOT NULL CHECK (role IN ('me', 'her')),
  bound_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.app_impersonations (
  auth_uid uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  target_member_id text,
  expires_at timestamptz
);

ALTER TABLE public.app_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_impersonations ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.app_is_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.app_identities i
    WHERE i.auth_uid = auth.uid() AND i.role = 'me'
  );
$$;

CREATE OR REPLACE FUNCTION public.app_current_subject()
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT ai.target_member_id
       FROM public.app_impersonations ai
      WHERE ai.auth_uid = auth.uid()
        AND ai.target_member_id IS NOT NULL
        AND (ai.expires_at IS NULL OR ai.expires_at > now())),
    (SELECT i.subject FROM public.app_identities i WHERE i.auth_uid = auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.bind_app_identity(p_code text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v jsonb;
BEGIN
  v := public.login_verify(p_code);
  IF COALESCE((v->>'ok')::boolean, false) THEN
    INSERT INTO public.app_identities (auth_uid, subject, role)
    VALUES (auth.uid(), COALESCE(v->>'member_id', 'me'), v->>'role')
    ON CONFLICT (auth_uid) DO UPDATE
      SET subject = EXCLUDED.subject, role = EXCLUDED.role, bound_at = now();
    DELETE FROM public.app_impersonations WHERE auth_uid = auth.uid();
  END IF;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_app_impersonation(p_member_id text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.app_is_admin() THEN
    RAISE EXCEPTION 'only admin can impersonate';
  END IF;
  INSERT INTO public.app_impersonations (auth_uid, target_member_id, expires_at)
  VALUES (auth.uid(), p_member_id, now() + interval '12 hours')
  ON CONFLICT (auth_uid) DO UPDATE
    SET target_member_id = EXCLUDED.target_member_id, expires_at = EXCLUDED.expires_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.clear_app_impersonation()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  DELETE FROM public.app_impersonations WHERE auth_uid = auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.app_is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.app_current_subject() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bind_app_identity(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_app_impersonation(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.clear_app_impersonation() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_current_subject() TO authenticated;
GRANT EXECUTE ON FUNCTION public.bind_app_identity(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_app_impersonation(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clear_app_impersonation() TO authenticated;

DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'couple_login_locations', 'couple_location_visibility', 'together_locations',
    'meals', 'posts', 'orders', 'feed_notifications', 'friendships'
  ]) LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'anon_all_' || t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'auth_all_' || t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'app_scoped_' || t, t);
  END LOOP;
END;
$$;

DROP POLICY IF EXISTS couple_login_locations_read ON public.couple_login_locations;
DROP POLICY IF EXISTS couple_login_locations_write ON public.couple_login_locations;
DROP POLICY IF EXISTS couple_location_visibility_read ON public.couple_location_visibility;
DROP POLICY IF EXISTS couple_location_visibility_write ON public.couple_location_visibility;

CREATE POLICY app_scoped_couple_login_locations ON public.couple_login_locations FOR ALL TO authenticated
  USING (public.app_is_admin() OR member_a::text = public.app_current_subject() OR member_b::text = public.app_current_subject())
  WITH CHECK (public.app_is_admin() OR member_a::text = public.app_current_subject() OR member_b::text = public.app_current_subject());

CREATE POLICY app_scoped_couple_location_visibility ON public.couple_location_visibility FOR ALL TO authenticated
  USING (public.app_is_admin() OR member_a::text = public.app_current_subject() OR member_b::text = public.app_current_subject())
  WITH CHECK (public.app_is_admin() OR member_a::text = public.app_current_subject() OR member_b::text = public.app_current_subject());

CREATE POLICY app_scoped_together_locations ON public.together_locations FOR ALL TO authenticated
  USING (public.app_is_admin() OR member_id::text = public.app_current_subject())
  WITH CHECK (public.app_is_admin() OR member_id::text = public.app_current_subject());

CREATE POLICY app_scoped_meals ON public.meals FOR ALL TO authenticated
  USING (public.app_is_admin() OR member_id::text = public.app_current_subject())
  WITH CHECK (public.app_is_admin() OR member_id::text = public.app_current_subject());

CREATE POLICY app_scoped_posts ON public.posts FOR ALL TO authenticated
  USING (public.app_is_admin() OR member_id::text = public.app_current_subject())
  WITH CHECK (public.app_is_admin() OR member_id::text = public.app_current_subject());

CREATE POLICY app_scoped_orders ON public.orders FOR ALL TO authenticated
  USING (public.app_is_admin() OR member_id::text = public.app_current_subject())
  WITH CHECK (public.app_is_admin() OR member_id::text = public.app_current_subject());

CREATE POLICY app_scoped_feed_notifications ON public.feed_notifications FOR ALL TO authenticated
  USING (public.app_is_admin() OR recipient = public.app_current_subject())
  WITH CHECK (public.app_is_admin() OR recipient = public.app_current_subject());

CREATE POLICY app_scoped_friendships ON public.friendships FOR ALL TO authenticated
  USING (public.app_is_admin() OR requester_id::text = public.app_current_subject() OR addressee_id::text = public.app_current_subject())
  WITH CHECK (public.app_is_admin() OR requester_id::text = public.app_current_subject() OR addressee_id::text = public.app_current_subject());

COMMIT;