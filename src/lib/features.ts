import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type Feature = "identity_check" | "scan_offers" | "scan_offer_prices" | "scan_offer_trial" | "email_automations" | "email_senders"
  | "end_date_reminders" | "export_links" | "extra_pages" | "connections" | "comparisons" | "alerts" | "feedback" | "whatsapp";

/** What Qertiva has switched on. The database refuses anything that is off; this only decides what to show. */
export function useFeatures() {
  const { data } = useQuery({
    queryKey: ["features"],
    staleTime: 300_000,
    queryFn: async () => {
      const { data: features, error } = await supabase.rpc("get_features");
      if (error) throw error;
      return features as Partial<Record<Feature, boolean>>;
    },
  });
  return data ?? {};
}

/** The last moment of a day in India, when a certificate chosen to end on it ends. */
export const endOfDay = (day: string) => new Date(`${day}T23:59:59+05:30`).toISOString();
/** A day in India as YYYY-MM-DD, some days from now. */
export const indiaDay = (days = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(Date.now() + days * 86_400_000);
