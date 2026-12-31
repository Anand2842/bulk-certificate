-- Template images are public, so only pictures the certificate maker can draw may be stored, up to 10 MB each.
-- Files already stored are not touched. To undo: set both columns to NULL.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp'], file_size_limit = 10485760
WHERE id = 'certificate-templates';
