import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export function usePublicCoupons() {
  return useQuery({
    queryKey: ["certificate-coupons"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("list_public_certificate_coupons");
      if (error) throw error;
      return data;
    },
    retry: false,
  });
}
