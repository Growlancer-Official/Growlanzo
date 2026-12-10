-- Autonomous AI support: audit of AI diagnostic actions and user satisfaction.
CREATE TABLE IF NOT EXISTS public.support_ai_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL,
  tool_name TEXT,
  input JSONB NOT NULL DEFAULT '{}'::jsonb,
  output JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'completed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_ai_actions_ticket
  ON public.support_ai_actions(ticket_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.support_satisfaction (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  review TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (ticket_id, user_id)
);

ALTER TABLE public.support_ai_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_satisfaction ENABLE ROW LEVEL SECURITY;

-- Admins can read all audit rows; users cannot read AI internals.
DROP POLICY IF EXISTS support_ai_actions_admin_read ON public.support_ai_actions;
CREATE POLICY support_ai_actions_admin_read ON public.support_ai_actions
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles_private pp WHERE pp.id = auth.uid() AND pp.is_admin = true));

-- Users can read and write their own satisfaction; admins can read all.
DROP POLICY IF EXISTS support_satisfaction_user_read ON public.support_satisfaction;
CREATE POLICY support_satisfaction_user_read ON public.support_satisfaction
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.profiles_private pp WHERE pp.id = auth.uid() AND pp.is_admin = true));

DROP POLICY IF EXISTS support_satisfaction_user_insert ON public.support_satisfaction;
CREATE POLICY support_satisfaction_user_insert ON public.support_satisfaction
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

-- Service role writes audit rows.
GRANT ALL ON public.support_ai_actions TO service_role;
GRANT ALL ON public.support_satisfaction TO service_role;