import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { launchOfferActive } from "@/lib/pricing";

/** None during the launch offer, when coupons are refused. */
export function usePublicCoupons() {
  return useQuery({
    queryKey: ["certificate-coupons"],
    enabled: !launchOfferActive(),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("list_public_certificate_coupons");
      if (error) throw error;
      return data;
    },
    retry: false,
  });
}
