-- DentalFlow (DCMS) — Private Supabase Storage Bucket for Deletion Affidavits
-- Run in Supabase SQL Editor or via `supabase db push`.
-- Enforces private-only storage (public = false), 3 MB limit, and PDF/JPG/PNG MIME types.
-- Backend accesses objects exclusively via SUPABASE_SERVICE_ROLE_KEY (which bypasses RLS).

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'affidavits',
  'affidavits',
  FALSE,
  3145728,
  ARRAY['application/pdf', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Ensure RLS is enabled on storage.objects and deny all direct anon/authenticated browser access.
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Deny public access to affidavits" ON storage.objects;
CREATE POLICY "Deny public access to affidavits"
  ON storage.objects
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (bucket_id <> 'affidavits')
  WITH CHECK (bucket_id <> 'affidavits');
