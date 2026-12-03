-- Lock down Supabase Storage "notes" bucket to private-only + server-enforced access.
-- Direct anon/client uploads, reads, overwrites, and deletes are denied by RLS;
-- all access must go through the Firebase-verified "notes-storage" Edge Function
-- using short-lived signed upload/read URLs.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'notes',
  'notes',
  false,
  26214400,
  ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/jpg']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 26214400,
  allowed_mime_types = ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'];

-- Remove any legacy permissive policies on the notes bucket
DROP POLICY IF EXISTS "Public Access" ON storage.objects;
DROP POLICY IF EXISTS "Allow public uploads" ON storage.objects;
DROP POLICY IF EXISTS "Allow anonymous uploads" ON storage.objects;
DROP POLICY IF EXISTS "Allow public read access" ON storage.objects;
DROP POLICY IF EXISTS "Enable insert access for all users 1qipc1_0" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated uploads" ON storage.objects;
DROP POLICY IF EXISTS "Allow public read" ON storage.objects;
DROP POLICY IF EXISTS "notes_public_read" ON storage.objects;
DROP POLICY IF EXISTS "notes_client_insert" ON storage.objects;
DROP POLICY IF EXISTS "notes_deny_direct_select" ON storage.objects;
DROP POLICY IF EXISTS "notes_deny_direct_insert" ON storage.objects;
DROP POLICY IF EXISTS "notes_deny_direct_update" ON storage.objects;
DROP POLICY IF EXISTS "notes_deny_direct_delete" ON storage.objects;

-- Deny direct anon/authenticated reads, writes, updates, and deletes on notes bucket.
-- Signed upload URLs (createSignedUploadUrl) and signed download URLs (createSignedUrl)
-- minted by the verified service_role Edge Function remain authorized without exposing
-- unapproved/pending files or permitting unvalidated client uploads.
CREATE POLICY "notes_deny_direct_select"
  ON storage.objects AS RESTRICTIVE FOR SELECT
  TO public
  USING (bucket_id <> 'notes');

CREATE POLICY "notes_deny_direct_insert"
  ON storage.objects AS RESTRICTIVE FOR INSERT
  TO public
  WITH CHECK (bucket_id <> 'notes');

CREATE POLICY "notes_deny_direct_update"
  ON storage.objects AS RESTRICTIVE FOR UPDATE
  TO public
  USING (bucket_id <> 'notes')
  WITH CHECK (bucket_id <> 'notes');

CREATE POLICY "notes_deny_direct_delete"
  ON storage.objects AS RESTRICTIVE FOR DELETE
  TO public
  USING (bucket_id <> 'notes');
