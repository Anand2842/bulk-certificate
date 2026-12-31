import { supabase } from "@/integrations/supabase/client";

/** What an account can issue now: this year's free certificates first, then bought credits. */
export interface CertificateUsage {
  plan: "free" | "starter" | "growth" | "institute" | "enterprise";
  state: "open" | "review" | "held" | "confirm_email" | "disposable_email" | "confirm_phone";
  free_limit: number;
  free_used: number;
  free_left: number;
  resets_at: string | null;
  paid_left: number;
  available: number;
}

/** Growth upwards: only the issuer's name shows, and the full analytics open. The database decides; this only picks what to show. */
export const hasGrowthPlan = (usage?: Pick<CertificateUsage, "plan">) => Boolean(usage && usage.plan !== "free" && usage.plan !== "starter");

/** Leave out the workspace to ask about the signed-in account. The issuer is the name that will be printed. */
export async function loadCertificateUsage(organizationId?: string, issuer?: string) {
  const { data, error } = await supabase.rpc("get_certificate_usage", { _organization_id: organizationId, _issuer: issuer });
  if (error) throw error;
  return data as unknown as CertificateUsage;
}

export const usageKey = "certificate-usage";

export const count = (value: number, noun = "certificate") => `${value.toLocaleString("en-IN")} ${noun}${value === 1 ? "" : "s"}`;

export const longDate = (value: string) =>
  new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

/** What issuing this many takes, and what is left after it. Free certificates go first, as in the database. */
export function creditUse({ free_left, paid_left }: CertificateUsage, quantity: number) {
  const free = Math.min(quantity, free_left);
  return { free, paid: quantity - free, freeAfter: free_left - free, paidAfter: paid_left - (quantity - free) };
}

/** The upgrade prompt, from 80% of the free certificates. Nothing is shown to someone who has bought enough. */
export function usagePrompt({ state, free_limit, free_used, paid_left, resets_at }: CertificateUsage) {
  if (state !== "open" || paid_left > 0 || !free_limit) return null;
  const more = resets_at ? ` You get ${free_limit.toLocaleString("en-IN")} more on ${longDate(resets_at)}.` : "";
  if (free_used >= free_limit) return { level: "full" as const, text: `You have used all ${count(free_limit, "free certificate")} for this year.${more}` };
  if (free_used >= free_limit * 0.8) return { level: "near" as const, text: `${count(free_limit - free_used, "free certificate")} left this year.${more}` };
  return null;
}
