export const SUPPORT_EMAIL: string = import.meta.env.VITE_SUPPORT_EMAIL || "justfun2842@gmail.com";

/** Set only after legal sign-off. Until then the policy, About and Contact pages stay drafts and nothing links to them. */
export const POLICIES_APPROVED = import.meta.env.VITE_POLICIES_APPROVED === "true";
export const policyLinks: [string, string][] = POLICIES_APPROVED
  ? [["/about", "About"], ["/contact", "Contact"], ["/terms", "Terms of Service"], ["/privacy", "Privacy Policy"], ["/refunds", "Refunds and cancellation"]] : [];
