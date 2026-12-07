CREATE FUNCTION public.get_certificate_queue_health()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH current_batches AS (
    SELECT status, created_at, lease_until, attempts, last_error
    FROM public.certificate_batches
    WHERE render_config IS NOT NULL AND (
      status IN ('pending', 'processing') OR finished_at >= now() - interval '1 hour'
    )
  ), tracked AS (
    SELECT *, status = 'pending' OR (status = 'processing' AND lease_until <= now()) AS waiting
    FROM current_batches
  )
  SELECT jsonb_build_object(
    'waiting_batches', count(*) FILTER (WHERE waiting),
    'processing_batches', count(*) FILTER (WHERE status = 'processing' AND lease_until > now()),
    'oldest_wait_seconds', coalesce(floor(extract(epoch FROM now() - min(created_at) FILTER (WHERE waiting))), 0),
    'repeated_failures', count(*) FILTER (WHERE attempts >= 2 AND last_error IS NOT NULL),
    'storage_errors', count(*) FILTER (WHERE last_error = 'storage'),
    'credit_exhaustion', count(*) FILTER (WHERE last_error = 'credits')
  ) FROM tracked;
$$;

REVOKE ALL ON FUNCTION public.get_certificate_queue_health() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_certificate_queue_health() TO service_role;
