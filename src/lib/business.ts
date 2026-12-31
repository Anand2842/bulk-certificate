export const SUPPORT_EMAIL: string = import.meta.env.VITE_SUPPORT_EMAIL || "justfun2842@gmail.com";

/** Set only after legal sign-off. Until then the policy, About and Contact pages stay drafts and nothing links to them. */
export const POLICIES_APPROVED = import.meta.env.VITE_POLICIES_APPROVED === "true";
export const policyLinks: [string, string][] = POLICIES_APPROVED
  ? [["/about", "About"], ["/contact", "Contact"], ["/terms", "Terms of Service"], ["/privacy", "Privacy Policy"], ["/refunds", "Refunds and cancellation"]] : [];

/** A change to the Terms, Privacy or Refund Policy that customers must hear about before it takes effect. The signed-in workspace shows it.
 *  Example: { text: "Our Terms change on 1 March 2027. Refunds now take 5 days.", path: "/terms", showUntil: "2027-03-31" } */
export const POLICY_NOTICE: { text: string; path: "/terms" | "/privacy" | "/refunds"; showUntil: string } | null = null;
