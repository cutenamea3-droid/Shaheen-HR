-- Record an admin's paperwork review for the exact versions viewed.
-- Additive only. Neither confirmation nor listing updates drug test records.
CREATE TABLE IF NOT EXISTS public.driver_drug_paperwork_reviews (
  ccf_id uuid NOT NULL REFERENCES public.driver_drug_test_events(id),
  mro_id uuid NOT NULL REFERENCES public.driver_drug_test_events(id),
  ccf_version timestamptz NOT NULL,
  mro_version timestamptz NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid NOT NULL,
  PRIMARY KEY (ccf_id, mro_id, ccf_version, mro_version)
);

ALTER TABLE public.driver_drug_paperwork_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_drug_paperwork_reviews FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.driver_drug_paperwork_reviews FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.driver_drug_paperwork_reviews_list()
RETURNS SETOF public.driver_drug_paperwork_reviews
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
SET row_security = off
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.driver_portal_is_admin() THEN
    RAISE EXCEPTION 'Admin Driver Compliance account required.';
  END IF;
  RETURN QUERY
    SELECT r.* FROM public.driver_drug_paperwork_reviews r
    JOIN public.driver_drug_test_events f ON f.id = r.ccf_id AND f.updated_at = r.ccf_version
    JOIN public.driver_drug_test_events m ON m.id = r.mro_id AND m.updated_at = r.mro_version
    WHERE f.deleted_at IS NULL AND m.deleted_at IS NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.driver_drug_paperwork_confirm(
  p_ccf_id uuid, p_mro_id uuid, p_ccf_version timestamptz, p_mro_version timestamptz
)
RETURNS SETOF public.driver_drug_paperwork_reviews
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
SET row_security = off
AS $$
DECLARE
  f public.driver_drug_test_events;
  m public.driver_drug_test_events;
  f_reason text;
  m_reason text;
  f_specimen text;
  m_specimen text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.driver_portal_is_admin() THEN
    RAISE EXCEPTION 'Admin Driver Compliance account required.';
  END IF;
  SELECT * INTO f FROM public.driver_drug_test_events WHERE id = p_ccf_id FOR SHARE;
  SELECT * INTO m FROM public.driver_drug_test_events WHERE id = p_mro_id FOR SHARE;
  IF f.id IS NULL OR m.id IS NULL OR f.deleted_at IS NOT NULL OR m.deleted_at IS NOT NULL
    OR f.updated_at IS DISTINCT FROM p_ccf_version OR m.updated_at IS DISTINCT FROM p_mro_version THEN
    RAISE EXCEPTION 'These records changed. Reopen the pair and review it again.';
  END IF;
  f_reason := regexp_replace(lower(btrim(coalesce(f.reason, ''))), '[[:space:]_-]+', '', 'g');
  m_reason := regexp_replace(lower(btrim(coalesce(m.reason, ''))), '[[:space:]_-]+', '', 'g');
  f_reason := CASE f_reason WHEN 'preemp' THEN 'preemployment' WHEN 'rtd' THEN 'returntoduty'
    WHEN 'followups' THEN 'followup' ELSE f_reason END;
  m_reason := CASE m_reason WHEN 'preemp' THEN 'preemployment' WHEN 'rtd' THEN 'returntoduty'
    WHEN 'followups' THEN 'followup' ELSE m_reason END;
  f_specimen := regexp_replace(lower(coalesce(f.specimen_id, '')), '[[:space:]_.-]+', '', 'g');
  m_specimen := regexp_replace(lower(coalesce(m.specimen_id, '')), '[[:space:]_.-]+', '', 'g');
  IF f.kind IS DISTINCT FROM 'federal_drug' OR m.kind IS DISTINCT FROM 'medical_review'
    OR f.driver_id <> m.driver_id OR f_specimen = '' OR f_specimen <> m_specimen
    OR f_reason = '' OR f_reason <> m_reason
    OR btrim(coalesce(f.event_date, '')) = '' OR btrim(coalesce(m.event_date, '')) = ''
    OR btrim(m.event_date) >= btrim(f.event_date) THEN
    RAISE EXCEPTION 'Only a date-order warning on a matching CCF and MRO can be acknowledged.';
  END IF;
  INSERT INTO public.driver_drug_paperwork_reviews (ccf_id, mro_id, ccf_version, mro_version, reviewed_by)
  VALUES (f.id, m.id, f.updated_at, m.updated_at, auth.uid())
  ON CONFLICT DO NOTHING;
  IF FOUND THEN
    PERFORM private.driver_sensitive_audit('drug_paperwork_review_ok', f.driver_id,
      jsonb_build_object('ccf_id', f.id, 'mro_id', m.id)::text);
  END IF;
  RETURN QUERY
    SELECT r.* FROM public.driver_drug_paperwork_reviews r
    WHERE r.ccf_id = f.id AND r.mro_id = m.id
      AND r.ccf_version = f.updated_at AND r.mro_version = m.updated_at;
END;
$$;

REVOKE ALL ON FUNCTION public.driver_drug_paperwork_reviews_list() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.driver_drug_paperwork_confirm(uuid, uuid, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.driver_drug_paperwork_reviews_list() TO authenticated;
GRANT EXECUTE ON FUNCTION public.driver_drug_paperwork_confirm(uuid, uuid, timestamptz, timestamptz) TO authenticated;
