import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { ENTERPRISE_EMAIL } from "@/lib/pricing";
import { count, loadCertificateUsage, longDate, usageKey, usagePrompt, type CertificateUsage } from "@/lib/usage";
import { errorMessage } from "@/lib/utils";

export function useCertificateUsage(organizationId?: string | null, issuer?: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [usageKey, user?.id, organizationId, issuer],
    enabled: Boolean(user && organizationId !== null),
    queryFn: () => loadCertificateUsage(organizationId ?? undefined, issuer),
  });
}

/** Free certificates used this year, bought credits, and the prompt to buy more. */
export function UsageMeter({ usage, buyLink = true, onDismiss }: { usage: CertificateUsage; buyLink?: boolean; onDismiss?: () => void }) {
  const prompt = usagePrompt(usage);
  return (
    <div className="space-y-3">
      {usage.free_limit > 0 && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
            <span className="font-semibold">Free certificates this year</span>
            <span className="tabular-nums text-muted-foreground">{usage.free_used.toLocaleString("en-IN")} of {usage.free_limit.toLocaleString("en-IN")} used</span>
          </div>
          <Progress value={Math.min(100, usage.free_used / usage.free_limit * 100)} aria-label="Free certificates used this year" className="h-2" />
          {!prompt && usage.resets_at && usage.state === "open" && <p className="text-xs text-muted-foreground">Starts again on {longDate(usage.resets_at)}.</p>}
        </div>
      )}
      {prompt && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3 text-sm">
          <p role="status">{prompt.text}</p>
          <div className="flex gap-2">
            {onDismiss && <Button size="sm" variant="ghost" onClick={onDismiss}>Hide</Button>}
            {buyLink && <Button size="sm" variant={prompt.level === "full" ? "default" : "outline"} asChild><Link to="/billing">Buy credits</Link></Button>}
          </div>
        </div>
      )}
      <UsageNotice usage={usage} />
    </div>
  );
}

/** Why the free certificates are limited or paused, and what to do about it. */
export function UsageNotice({ usage }: { usage: CertificateUsage }) {
  if (usage.state === "open") return null;
  return (
    <div role="status" className="space-y-3 rounded-xl border border-warning/40 bg-warning-soft p-3 text-sm">
      {usage.state === "review" && <p>We are checking this account because another account uses the same details. You can issue {count(usage.free_limit, "free certificate")} for now. Bought credits work as normal.</p>}
      {usage.state === "held" && <p>Free certificates are paused on this account. Bought credits work as normal.</p>}
      {usage.state === "disposable_email" && <p>Free certificates need a permanent email address. Bought credits work as normal.</p>}
      {(usage.state === "review" || usage.state === "held" || usage.state === "disposable_email") && (
        <a className="font-semibold underline" href={`mailto:${ENTERPRISE_EMAIL}?subject=Free%20certificates`}>Contact support</a>
      )}
      {usage.state === "confirm_email" && <ConfirmEmail />}
      {usage.state === "confirm_phone" && <ConfirmPhone />}
    </div>
  );
}

function ConfirmEmail() {
  const { user } = useAuth();
  const [sent, setSent] = useState(false);
  return (
    <>
      <p>Confirm your email address to use your free certificates.</p>
      <Button size="sm" variant="outline" disabled={sent || !user?.email} onClick={async () => {
        const { error } = await supabase.auth.resend({ type: "signup", email: user!.email! });
        if (error) toast({ title: "Could not send the email", description: errorMessage(error, "Try again in a minute."), variant: "destructive" });
        else setSent(true);
      }}>{sent ? "Sent. Check your inbox" : "Send the link again"}</Button>
    </>
  );
}

function ConfirmPhone() {
  const queryClient = useQueryClient();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const digits = phone.replace(/\D/g, "");
    const number = digits.length === 10 ? `+91${digits}` : `+${digits}`;
    const { error: failure } = sentTo
      ? await supabase.auth.verifyOtp({ phone: sentTo, token: code.trim(), type: "phone_change" })
      : await supabase.auth.updateUser({ phone: number });
    if (failure) setError(errorMessage(failure, "Could not check this number. Try again."));
    else if (sentTo) await queryClient.invalidateQueries({ queryKey: [usageKey] });
    else setSentTo(number);
    setBusy(false);
  }

  return (
    <form className="space-y-2" onSubmit={(event) => void submit(event)}>
      <Label htmlFor="confirm-phone">{sentTo ? `Code sent to ${sentTo}` : "Confirm a mobile number to use your free certificates"}</Label>
      <div className="flex flex-wrap gap-2">
        {sentTo
          ? <Input id="confirm-phone" key="code" inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(event) => setCode(event.target.value)} className="w-40 bg-card" />
          : <Input id="confirm-phone" key="phone" type="tel" autoComplete="tel" required value={phone} onChange={(event) => setPhone(event.target.value)} className="w-52 bg-card" />}
        <Button type="submit" disabled={busy}>{sentTo ? "Confirm" : "Send code"}</Button>
        {sentTo && <Button type="button" variant="ghost" onClick={() => { setSentTo(""); setCode(""); setError(""); }}>Change number</Button>}
      </div>
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </form>
  );
}
