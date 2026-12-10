-- Align the machine-readable support tier with the published commitment:
-- acknowledgement within 1 hour, target resolution within 24 hours — the same
-- for every account. Premium changes queue position, never the promise.
CREATE OR REPLACE FUNCTION public.my_support_tier()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_pro boolean;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'tier', 'none', 'plan', 'none',
      'acknowledgement_hours', 1, 'resolution_hours', 24,
      'first_response_hours', 1,
      'can_choose_urgent', false, 'escalated', false
    );
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;
  v_pro := public.user_has_active_pro(v_uid);

  RETURN jsonb_build_object(
    'tier', CASE WHEN v_pro THEN 'priority' ELSE 'basic' END,
    'plan', CASE WHEN v_pro THEN 'premium' ELSE 'free' END,
    'role', v_role,
    'acknowledgement_hours', 1,
    'resolution_hours', 24,
    -- Kept for older callers: the acknowledgement target is 1 hour on both plans.
    'first_response_hours', 1,
    'can_choose_urgent', v_pro,
    'escalated', v_pro
  );
END;
$$;

REVOKE ALL ON FUNCTION public.my_support_tier() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_support_tier() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
