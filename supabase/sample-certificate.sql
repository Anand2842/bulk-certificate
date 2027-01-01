-- The record behind the public sample certificate (src/lib/sample-certificate.ts). Everything in it is made up.
-- Safe to run again: it adds the record once and never changes or deletes anything.
-- A support account is its owner on paper, because every issuer needs one. It is not a member, so the sample never shows up in that person's workspace.
DO $$
DECLARE
  org constant uuid := '5a3e1c9b-0000-4000-8000-000000000001';
  design constant uuid := '5a3e1c9b-0000-4000-8000-000000000002';
  owner uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM public.certificates WHERE serial_number = 'QRT-2027-SAMPLE') THEN RETURN; END IF;
  SELECT s.user_id INTO owner FROM public.support_staff AS s ORDER BY s.added_at LIMIT 1;
  IF owner IS NULL THEN RAISE EXCEPTION 'Add a support account first. The sample needs an owner.'; END IF;

  INSERT INTO public.organizations (id, name, slug, owner_id, verification_description)
  VALUES (org, 'Qertiva Sample Institute', 'qertiva-sample-institute', owner,
    'This is a sample. The person, the institute and the course are made up, and nobody earned this certificate.');
  DELETE FROM public.organization_members WHERE organization_id = org;
  INSERT INTO public.templates (id, organization_id, name, created_by, verification_fields)
  VALUES (design, org, 'Sample', owner, ARRAY['course', 'date']);
  INSERT INTO public.certificates (organization_id, template_id, serial_number, verification_token, recipient_name, recipient_data, status, issued_at, language)
  VALUES (org, design, 'QRT-2027-SAMPLE', '5a3e1c9b7d2f4086b1e4a9c05d7f3268', 'Asha Example',
    '{"course": "Sample Course in Data Analytics", "date": "1 January 2027"}', 'active', '2027-01-01 12:00:00+05:30', 'en');
END $$;
