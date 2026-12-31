import { POLICY_NOTICE } from "@/lib/business";

/** Tells signed-in customers about a change to the Terms, Privacy or Refund Policy, as those pages promise. */
export function PolicyNotice({ notice = POLICY_NOTICE }: { notice?: typeof POLICY_NOTICE }) {
  if (!notice || new Date() > new Date(`${notice.showUntil}T23:59:59+05:30`)) return null;
  return (
    <p role="status" className="border-b bg-secondary px-4 py-3 text-sm sm:px-6">
      {notice.text} <a href={notice.path} className="font-semibold text-primary underline">Read the new version</a>
    </p>
  );
}
