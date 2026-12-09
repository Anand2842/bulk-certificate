-- Run against a local migrated database. The fixture is rolled back.
BEGIN;
SET LOCAL TIME ZONE 'America/Los_Angeles';

INSERT INTO auth.users (id) VALUES
  ('7f000001-0000-4000-8000-000000000001'),
  ('7f000001-0000-4000-8000-000000000002'),
  ('7f000001-0000-4000-8000-000000000003');

INSERT INTO public.organizations (id, name, slug, owner_id) VALUES
  ('7f000002-0000-4000-8000-000000000001', 'Funnel fixture', 'funnel-fixture-workspace', '7f000001-0000-4000-8000-000000000001'),
  ('7f000002-0000-4000-8000-000000000002', 'Outside fixture', 'funnel-fixture-outside', '7f000001-0000-4000-8000-000000000002'),
  ('7f000002-0000-4000-8000-000000000003', 'Empty fixture', 'funnel-fixture-empty', '7f000001-0000-4000-8000-000000000001');

INSERT INTO public.organization_members (organization_id, user_id, role) VALUES
  ('7f000002-0000-4000-8000-000000000001', '7f000001-0000-4000-8000-000000000003', 'member');

INSERT INTO public.templates (id, organization_id, name, created_by) VALUES
  ('7f000003-0000-4000-8000-000000000001', '7f000002-0000-4000-8000-000000000001', 'Funnel template', '7f000001-0000-4000-8000-000000000001'),
  ('7f000003-0000-4000-8000-000000000002', '7f000002-0000-4000-8000-000000000002', 'Outside template', '7f000001-0000-4000-8000-000000000002');

INSERT INTO public.certificate_batches (id, organization_id, template_id, name, status, created_by) VALUES
  ('7f000004-0000-4000-8000-000000000001', '7f000002-0000-4000-8000-000000000001', '7f000003-0000-4000-8000-000000000001', 'private-fixture-batch-one', 'completed', '7f000001-0000-4000-8000-000000000001'),
  ('7f000004-0000-4000-8000-000000000002', '7f000002-0000-4000-8000-000000000001', '7f000003-0000-4000-8000-000000000001', 'private-fixture-batch-two', 'completed', '7f000001-0000-4000-8000-000000000001'),
  ('7f000004-0000-4000-8000-000000000003', '7f000002-0000-4000-8000-000000000002', '7f000003-0000-4000-8000-000000000002', 'private-fixture-batch-outside', 'completed', '7f000001-0000-4000-8000-000000000002');

INSERT INTO public.certificates (id, organization_id, template_id, batch_id, serial_number, recipient_name, recipient_email) VALUES
  ('7f000005-0000-4000-8000-000000000001', '7f000002-0000-4000-8000-000000000001', '7f000003-0000-4000-8000-000000000001', '7f000004-0000-4000-8000-000000000001', 'private-fixture-serial-one', 'Private holder', 'private-fixture@example.test'),
  ('7f000005-0000-4000-8000-000000000002', '7f000002-0000-4000-8000-000000000001', '7f000003-0000-4000-8000-000000000001', '7f000004-0000-4000-8000-000000000001', 'private-fixture-serial-two', 'Private holder', 'private-fixture@example.test'),
  ('7f000005-0000-4000-8000-000000000003', '7f000002-0000-4000-8000-000000000001', '7f000003-0000-4000-8000-000000000001', '7f000004-0000-4000-8000-000000000002', 'private-fixture-serial-three', 'Private holder', 'private-fixture@example.test'),
  ('7f000005-0000-4000-8000-000000000004', '7f000002-0000-4000-8000-000000000001', '7f000003-0000-4000-8000-000000000001', NULL, 'private-fixture-serial-four', 'Private holder', 'private-fixture@example.test'),
  ('7f000005-0000-4000-8000-000000000005', '7f000002-0000-4000-8000-000000000002', '7f000003-0000-4000-8000-000000000002', '7f000004-0000-4000-8000-000000000003', 'private-fixture-serial-outside', 'Private holder', 'private-fixture@example.test');

-- Expiration leaves earlier verification events in the funnel.
UPDATE public.certificates SET status = 'expired' WHERE id = '7f000005-0000-4000-8000-000000000003';

WITH clock AS (SELECT date_trunc('day', now() AT TIME ZONE 'UTC') AS utc_midnight),
seed(cert, offset_time, kind) AS (VALUES
  ('7f000005-0000-4000-8000-000000000001', interval '0', 'verification'),
  ('7f000005-0000-4000-8000-000000000001', interval '0', 'issuer_cta_click'),
  ('7f000005-0000-4000-8000-000000000002', interval '-1 day', 'verification'),
  ('7f000005-0000-4000-8000-000000000002', interval '-1 day', 'issuer_cta_click'),
  ('7f000005-0000-4000-8000-000000000002', interval '-1 day', 'issuer_cta_click'),
  ('7f000005-0000-4000-8000-000000000001', interval '-6 days', 'verification'),
  ('7f000005-0000-4000-8000-000000000004', interval '-3 days', 'issuer_cta_click'),
  ('7f000005-0000-4000-8000-000000000003', interval '-6 days -1 second', 'verification'),
  ('7f000005-0000-4000-8000-000000000001', interval '-29 days', 'verification'),
  ('7f000005-0000-4000-8000-000000000003', interval '-29 days', 'issuer_cta_click'),
  ('7f000005-0000-4000-8000-000000000003', interval '-30 days', 'verification'),
  ('7f000005-0000-4000-8000-000000000002', interval '-89 days', 'issuer_cta_click'),
  ('7f000005-0000-4000-8000-000000000004', interval '-89 days', 'verification'),
  ('7f000005-0000-4000-8000-000000000001', interval '-89 days -1 second', 'verification'),
  ('7f000005-0000-4000-8000-000000000005', interval '0', 'verification'),
  ('7f000005-0000-4000-8000-000000000001', interval '1 day', 'verification')
)
INSERT INTO public.certificate_verifications (certificate_id, verified_at, event_type, ip_address, user_agent)
SELECT seed.cert::uuid, (clock.utc_midnight + seed.offset_time) AT TIME ZONE 'UTC',
  seed.kind, '192.0.2.199', 'private-fixture-agent'
FROM seed CROSS JOIN clock;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '7f000001-0000-4000-8000-000000000001';
DO $$
DECLARE
  org uuid := '7f000002-0000-4000-8000-000000000001';
  today date := (now() AT TIME ZONE 'UTC')::date;
  report jsonb;
BEGIN
  report := public.get_verification_funnel(org, 7);
  IF jsonb_build_array(report->'scans', report->'cta_clicks', report->'distinct_certificates_scanned')
    IS DISTINCT FROM '[3,4,2]'::jsonb
    OR coalesce(abs((report->>'clicks_per_scan')::numeric - 4.0 / 3), 1) > 0.00000001 THEN
    RAISE EXCEPTION 'Unexpected 7-day totals: %', report;
  END IF;
  IF (report->>'start_day')::date IS DISTINCT FROM today - 6
    OR (report->>'end_day')::date IS DISTINCT FROM today
    OR jsonb_array_length(report->'daily') IS DISTINCT FROM 7
    OR report#>'{daily,0,scans}' IS DISTINCT FROM '1'::jsonb
    OR report#>'{daily,1,scans}' IS DISTINCT FROM '0'::jsonb
    OR report#>'{daily,6,cta_clicks}' IS DISTINCT FROM '1'::jsonb THEN
    RAISE EXCEPTION 'UTC buckets or zero-fill are incorrect: %', report->'daily';
  END IF;
  IF report#>>'{top_certificates,0,id}' IS DISTINCT FROM '7f000005-0000-4000-8000-000000000001'
    OR report#>'{top_certificates,0,scans}' IS DISTINCT FROM '2'::jsonb
    OR report#>'{top_certificates,2,cta_clicks}' IS DISTINCT FROM '1'::jsonb
    OR report#>>'{top_batches,0,id}' IS DISTINCT FROM '7f000004-0000-4000-8000-000000000001'
    OR report#>'{top_batches,0,scans}' IS DISTINCT FROM '3'::jsonb OR jsonb_array_length(report->'top_batches') <> 1 THEN
    RAISE EXCEPTION 'Unexpected rankings: %', report;
  END IF;
  IF report::text ~ 'private-fixture|Private holder|192\.0\.2\.199|7f000005-0000-4000-8000-000000000005' THEN
    RAISE EXCEPTION 'Report contains private fields or cross-workspace events';
  END IF;

  report := public.get_verification_funnel(org, 30);
  IF jsonb_build_array(report->'scans', report->'cta_clicks', report->'distinct_certificates_scanned')
    IS DISTINCT FROM '[5,5,3]'::jsonb OR jsonb_array_length(report->'daily') <> 30
    OR report#>>'{top_batches,1,id}' IS DISTINCT FROM '7f000004-0000-4000-8000-000000000002' THEN
    RAISE EXCEPTION 'Unexpected 30-day report: %', report;
  END IF;
  report := public.get_verification_funnel(org, 90);
  IF jsonb_build_array(report->'scans', report->'cta_clicks', report->'distinct_certificates_scanned')
    IS DISTINCT FROM '[7,6,4]'::jsonb OR jsonb_array_length(report->'daily') <> 90 THEN
    RAISE EXCEPTION 'Unexpected 90-day report: %', report;
  END IF;

  report := public.get_verification_funnel('7f000002-0000-4000-8000-000000000003', 7);
  IF jsonb_build_array(report->'scans', report->'cta_clicks', report->'distinct_certificates_scanned', report->'clicks_per_scan')
    IS DISTINCT FROM '[0,0,0,null]'::jsonb OR jsonb_array_length(report->'daily') <> 7
    OR report->'top_certificates' IS DISTINCT FROM '[]'::jsonb OR report->'top_batches' IS DISTINCT FROM '[]'::jsonb THEN
    RAISE EXCEPTION 'Unexpected empty report: %', report;
  END IF;

  BEGIN
    PERFORM public.get_verification_funnel(org, 14);
    RAISE EXCEPTION 'Unsupported range was accepted';
  EXCEPTION WHEN SQLSTATE 'PT400' THEN NULL;
  END;
  BEGIN
    PERFORM public.get_verification_funnel('7f000002-0000-4000-8000-000000000002', 7);
    RAISE EXCEPTION 'Cross-workspace request was accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;

SET LOCAL request.jwt.claim.sub = '7f000001-0000-4000-8000-000000000003';
DO $$
BEGIN
  PERFORM public.get_verification_funnel('7f000002-0000-4000-8000-000000000001', 7);
  RAISE EXCEPTION 'Workspace member accessed admin analytics';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END;
$$;

RESET ROLE;
SET LOCAL ROLE anon;
SET LOCAL request.jwt.claim.sub = '';
DO $$
BEGIN
  PERFORM public.get_verification_funnel('7f000002-0000-4000-8000-000000000001', 7);
  RAISE EXCEPTION 'Anonymous caller accessed admin analytics';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END;
$$;

ROLLBACK;
