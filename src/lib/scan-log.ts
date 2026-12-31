import { supabase } from "@/integrations/supabase/client";

// Off until the privacy policy says that the approximate city and state are recorded.
const SCAN_PLACES = import.meta.env.VITE_SCAN_PLACES === "true";

async function place(): Promise<{ city?: string; region?: string }> {
  if (!SCAN_PLACES) return {};
  try {
    const response = await fetch("/api/place", { signal: AbortSignal.timeout(2000) });
    const { city, region } = await response.json();
    return { city: city ?? undefined, region: region ?? undefined };
  } catch {
    return {}; // the check still counts, without a place
  }
}

/** Counts one check, after the result shows. Nothing waits for it. */
export async function logScan(token: string, typed: boolean) {
  const { city, region } = await place();
  await supabase.rpc("log_certificate_verification", { _token: token, _user_agent: navigator.userAgent, _typed: typed, _city: city, _region: region });
}
