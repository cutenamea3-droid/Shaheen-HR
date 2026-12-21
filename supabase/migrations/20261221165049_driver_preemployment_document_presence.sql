-- Driver Compliance project only. Returns checklist evidence without exposing the drug register.
CREATE SCHEMA IF NOT EXISTS driver_checklist_private;
REVOKE ALL ON SCHEMA driver_checklist_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA driver_checklist_private TO authenticated;

CREATE OR REPLACE FUNCTION driver_checklist_private.preemployment_document_presence()
RETURNS TABLE (driver_id text, chain_of_custody boolean, drug_test boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT public.driver_portal_can_access() THEN
    RAISE EXCEPTION 'Active Driver Compliance account required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH active_docs AS MATERIALIZED (
    SELECT e.id, e.driver_id, e.testing_event_id, e.kind,
      regexp_replace(lower(coalesce(e.specimen_id, '')), '[[:space:]_.-]+', '', 'g') AS specimen,
      regexp_replace(lower(coalesce(e.reason, '')), '[[:space:]_-]+', '', 'g') IN ('preemployment', 'preemp') AS preemployment,
      regexp_replace(coalesce(e.event_date, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g') AS doc_date
    FROM public.driver_drug_test_events e
    WHERE e.deleted_at IS NULL AND e.kind IN ('federal_drug', 'medical_review')
      AND (
        regexp_replace(coalesce(e.specimen_id, ''), '[[:space:]_.-]+', '', 'g') <> ''
        OR coalesce(e.reason, '') ~ '[^[:space:]]'
        OR coalesce(e.collection_context, '') ~ '[^[:space:]]'
      )
  ), linked AS MATERIALIZED (
    SELECT f.driver_id, f.id AS ccf_id, m.id AS mro_id,
      f.preemployment AND m.preemployment AND f.specimen <> '' AND f.specimen = m.specimen
        AND (f.doc_date = '' OR m.doc_date = '' OR f.doc_date COLLATE "C" <= m.doc_date COLLATE "C") AS matches
    FROM active_docs f
    JOIN active_docs m ON m.driver_id = f.driver_id AND m.testing_event_id = f.testing_event_id
    WHERE f.kind = 'federal_drug' AND m.kind = 'medical_review'
  ), unlinked_pairs AS (
    -- The register also matches a unique specimen/reason pair across legacy event IDs.
    -- Already linked documents, including conflicted pairs, cannot be reassigned here.
    SELECT d.driver_id
    FROM active_docs d
    WHERE d.preemployment AND d.specimen <> ''
      AND NOT EXISTS (SELECT 1 FROM linked l WHERE d.id IN (l.ccf_id, l.mro_id))
    GROUP BY d.driver_id, d.specimen
    HAVING count(*) FILTER (WHERE d.kind = 'federal_drug') = 1
      AND count(*) FILTER (WHERE d.kind = 'medical_review') = 1
      AND (
        max(d.doc_date) FILTER (WHERE d.kind = 'federal_drug') = ''
        OR max(d.doc_date) FILTER (WHERE d.kind = 'medical_review') = ''
        OR (max(d.doc_date COLLATE "C") FILTER (WHERE d.kind = 'federal_drug'))
           <= (max(d.doc_date COLLATE "C") FILTER (WHERE d.kind = 'medical_review'))
      )
  ), matched_drivers AS (
    SELECT l.driver_id FROM linked l WHERE l.matches
    UNION
    SELECT u.driver_id FROM unlinked_pairs u
  ), ccf_drivers AS (
    SELECT DISTINCT e.driver_id FROM active_docs e
    WHERE e.kind = 'federal_drug' AND e.preemployment AND e.specimen <> ''
  )
  SELECT c.driver_id, true, m.driver_id IS NOT NULL
  FROM ccf_drivers c LEFT JOIN matched_drivers m ON m.driver_id = c.driver_id
  ORDER BY c.driver_id;
END;
$$;

REVOKE ALL ON FUNCTION driver_checklist_private.preemployment_document_presence() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION driver_checklist_private.preemployment_document_presence() TO authenticated;

CREATE OR REPLACE FUNCTION public.driver_preemployment_document_presence()
RETURNS TABLE (driver_id text, chain_of_custody boolean, drug_test boolean)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT * FROM driver_checklist_private.preemployment_document_presence();
$$;

REVOKE ALL ON FUNCTION public.driver_preemployment_document_presence() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.driver_preemployment_document_presence() TO authenticated;
