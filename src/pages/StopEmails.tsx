import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Helmet } from "react-helmet-async";
import { useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { IssuerBrand, PublicLayout } from "@/components/PublicLayout";
import { supabase } from "@/integrations/supabase/client";

/** Where the "stop these emails" link in every certificate email leads. It stops nothing until the button is pressed, because mail scanners open links. */
const StopEmails = () => {
  const { token = "" } = useParams<{ token: string }>();
  const [stopped, setStopped] = useState(false);
  const [failed, setFailed] = useState(false);
  const choice = useQuery({
    queryKey: ["email-choice", token],
    queryFn: async () => {
      if (!/^[0-9a-f-]{36}$/i.test(token)) return null;
      const { data, error } = await supabase.rpc("get_email_choice", { _token: token });
      if (error) throw error;
      return data as unknown as { org_name: string; show_qertiva: boolean; stopped: boolean } | null;
    },
  });
  const issuer = choice.data?.org_name;

  async function stop() {
    setFailed(false);
    const { data, error } = await supabase.rpc("stop_certificate_emails", { _token: token });
    if (error || !data) setFailed(true);
    else setStopped(true);
  }

  return (
    <PublicLayout brand={choice.isPending ? <span /> : choice.data?.show_qertiva === false ? <IssuerBrand name={choice.data.org_name} /> : undefined}>
      <Helmet><title>Stop emails</title><meta name="robots" content="noindex" /><meta name="referrer" content="no-referrer" /></Helmet>
      {choice.isPending ? <p role="status" className="text-sm text-muted-foreground">Opening…</p>
        : choice.isError ? (
          <div className="space-y-3">
            <h1 className="text-3xl font-extrabold tracking-tight">Connection problem</h1>
            <Button onClick={() => void choice.refetch()}>Try again</Button>
          </div>
        ) : !choice.data ? (
          <div className="space-y-3">
            <h1 className="text-3xl font-extrabold tracking-tight">Link not found</h1>
            <p className="text-sm text-muted-foreground">Open the full link from your email.</p>
          </div>
        ) : (stopped || choice.data.stopped) ? (
          <div role="status" className="space-y-3">
            <h1 className="text-3xl font-extrabold tracking-tight">Emails stopped</h1>
            <p className="text-sm text-muted-foreground">{issuer} can no longer email you certificates or reminders through this service. Your certificates still work.</p>
          </div>
        ) : (
          <div className="space-y-4">
            <h1 className="text-3xl font-extrabold tracking-tight">Stop emails from {issuer}?</h1>
            <p className="text-sm text-muted-foreground">You will get no more certificate emails or reminders from them. This cannot be turned back on from here. Certificates you already have still work.</p>
            {failed && <p role="alert" className="text-sm text-destructive">Could not save this. Try again.</p>}
            <Button onClick={() => void stop()}>Stop these emails</Button>
          </div>
        )}
    </PublicLayout>
  );
};

export default StopEmails;
