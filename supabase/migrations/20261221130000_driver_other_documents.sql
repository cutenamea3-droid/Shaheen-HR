-- Files belong to Driver Compliance. Keep file reads and new uploads restricted to active admins.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'driver-other-documents', 'driver-other-documents', false, 10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[]
)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY driver_other_documents_read ON storage.objects
FOR SELECT TO authenticated
USING (bucket_id = 'driver-other-documents' AND (SELECT public.driver_portal_is_admin()));

CREATE POLICY driver_other_documents_upload ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'driver-other-documents' AND (SELECT public.driver_portal_is_admin())
  AND name ~ '^[a-f0-9]+/[0-9a-f-]{36}_[A-Za-z0-9._-]+$'
);
