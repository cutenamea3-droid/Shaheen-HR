-- Additive, per-user Accountability Center storage. Target: driver project only.
CREATE TABLE public.responsibility_accounts (
  user_id uuid PRIMARY KEY DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object')
);

ALTER TABLE public.responsibility_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.responsibility_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT (user_id, state), UPDATE (state, revision)
  ON public.responsibility_accounts TO authenticated;

CREATE POLICY responsibility_read ON public.responsibility_accounts FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT public.driver_portal_is_admin()));
CREATE POLICY responsibility_create ON public.responsibility_accounts FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT public.driver_portal_is_admin()));
CREATE POLICY responsibility_change ON public.responsibility_accounts FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT public.driver_portal_is_admin()))
  WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT public.driver_portal_is_admin()));
