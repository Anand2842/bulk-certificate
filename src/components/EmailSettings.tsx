import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { copyText } from "@/components/LinkedInShare";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { callFunction } from "@/lib/edge-function";
import { useFeatures, type Feature } from "@/lib/features";
import { errorMessage } from "@/lib/utils";

type DnsRecord = { record?: string; type: string; name: string; value: string; priority?: number; status?: string };
type Sender = { domain: string; local_part: string; status: "pending" | "verified" | "failed"; records: DnsRecord[]; tested_at?: string | null };
type Choices = Record<"remind_unopened" | "nudge_share" | "remind_ending" | "notify_ending" | "monthly_report" | "weekly_report" | "notify_leads" | "notify_scan_spike" | "notify_delivery", boolean>;
type Settings = Choices & { sender: Sender | null; suspended: string | null; plan: string };

const toRecipients: [keyof Choices, string, string][] = [
  ["remind_unopened", "Remind people who have not opened their certificate", "Up to two, three days apart."],
  ["nudge_share", "Ask people who downloaded it to share it", "Once, a day later, if they have not."],
  ["remind_ending", "Tell people when their certificate is about to end", "30 days and 7 days before the end date."],
];
const toYou: [keyof Choices, string, string, Feature][] = [
  ["notify_leads", "A new enquiry arrives", "Up to 20 a day. The rest are in Enquiries.", "scan_offers"],
  ["notify_ending", "Certificates are about to end", "Starter gets one email, 30 days before. Growth and above also get one 7 days and one day before.", "end_date_reminders"],
  ["notify_scan_spike", "Checks rise sharply", "Growth plan and above. Once a week at most.", "alerts"],
  ["notify_delivery", "Many emails from a batch do not arrive", "", "alerts"],
  ["monthly_report", "A short report every month", "Growth plan and above.", "email_automations"],
  ["weekly_report", "A short report every week", "Institute plan and above.", "email_automations"],
];

/** What is sent automatically, and from which address. */
export default function EmailSettings({ organizationId }: { organizationId: string }) {
  const features = useFeatures();
  const [error, setError] = useState("");
  const settings = useQuery({
    queryKey: ["email-settings", organizationId],
    queryFn: async () => {
      const { data, error: failure } = await supabase.rpc("get_email_settings", { _organization_id: organizationId });
      if (failure) throw failure;
      if (!data) throw new Error("Only workspace admins can open this.");
      return data as unknown as Settings;
    },
  });
  if (settings.isPending) return <p role="status" className="workspace-panel p-6 text-sm text-muted-foreground">Loading email settings…</p>;
  if (settings.isError) return <p role="alert" className="workspace-panel p-6 text-sm">{errorMessage(settings.error, "Could not load email settings.")} <Button variant="outline" size="sm" onClick={() => void settings.refetch()}>Try again</Button></p>;
  const { sender, suspended, plan } = settings.data;
  const growth = plan !== "free" && plan !== "starter";
  const forYou = toYou.filter(([, , , feature]) => features[feature]);

  async function change(key: keyof Choices, on: boolean) {
    setError("");
    const { error: failure } = await supabase.rpc("save_email_settings", { _organization_id: organizationId, _settings: { [key]: on } });
    if (failure) setError(errorMessage(failure, "Could not save. Try again."));
    await settings.refetch();
  }
  const list = (rows: (typeof toYou[number] | typeof toRecipients[number])[], locked: (key: keyof Choices) => boolean) => (
    <ul className="divide-y">
      {rows.map(([key, label, note]) => (
        <li key={key} className="py-2.5"><label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-1" checked={settings.data[key]} disabled={locked(key) && !settings.data[key]} onChange={(event) => void change(key, event.target.checked)} />
          <span><span className="font-medium">{label}</span>{note && <span className="block text-xs text-muted-foreground">{note}</span>}</span>
        </label></li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-5">
      {suspended && <p role="alert" className="workspace-panel p-4 text-sm">Sending is paused: {suspended} Contact support to start again.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {features.email_automations && (
        <section aria-labelledby="to-recipients" className="workspace-panel p-4 sm:p-5">
          <h2 id="to-recipients" className="text-lg font-extrabold">Emails to recipients</h2>
          {!growth && <p className="text-sm text-muted-foreground">Automatic emails come with the Growth plan.</p>}
          {list(toRecipients.filter(([key]) => key !== "remind_ending" || features.end_date_reminders), () => !growth)}
          <p className="text-xs text-muted-foreground">Reminders to open or share are at least three days apart. Every email has a link to stop them.</p>
        </section>
      )}
      {forYou.length > 0 && <section aria-labelledby="to-you" className="workspace-panel p-4 sm:p-5">
        <h2 id="to-you" className="text-lg font-extrabold">Emails to you</h2>
        {list(forYou, (key) => (key === "monthly_report" && !growth) || (key === "weekly_report" && plan !== "institute" && plan !== "enterprise"))}
      </section>}
      {features.email_senders && <SenderSetup organizationId={organizationId} sender={sender} growth={growth} onChanged={() => void settings.refetch()} />}
    </div>
  );
}

const senderStatus = { pending: "Waiting for your DNS records", verified: "Ready", failed: "The records are not right yet" };

function SenderSetup({ organizationId, sender, growth, onChanged }: { organizationId: string; sender: Sender | null; growth: boolean; onChanged: () => void }) {
  const [address, setAddress] = useState(sender ? `${sender.local_part}@${sender.domain}` : "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();

  async function run(body: Record<string, unknown>, done: (status: Sender["status"]) => string) {
    setBusy(true);
    setMessage(undefined);
    try {
      const { status } = await callFunction<{ status: Sender["status"] }>("email-sender", { organizationId, ...body }, "Could not finish. Try again.");
      setMessage({ text: done(status) });
      onChanged();
    } catch (failure) {
      setMessage({ text: errorMessage(failure, "Could not finish. Try again."), error: true });
    } finally {
      setBusy(false);
    }
  }
  const add = (event: FormEvent) => {
    event.preventDefault();
    const [localPart, domain] = address.trim().split("@");
    void run({ action: "add", localPart, domain }, () => "Saved. Add the records below at the company that manages your domain.");
  };

  return (
    <section aria-labelledby="sender-heading" className="workspace-panel space-y-4 p-4 sm:p-5">
      <div><h2 id="sender-heading" className="text-lg font-extrabold">Send from your own address</h2>
        <p className="text-sm text-muted-foreground">{growth ? "Recipients see your address instead of ours. Until it is ready, emails go from ours." : "This comes with the Growth plan."}</p></div>
      {growth && (
        <>
          <form className="flex flex-wrap items-end gap-2" onSubmit={add}>
            <div className="min-w-0 flex-1 space-y-1.5"><Label htmlFor="sender-address">Address</Label>
              <Input id="sender-address" type="email" required value={address} placeholder="certificates@yourinstitute.in" onChange={(event) => setAddress(event.target.value)} /></div>
            <Button type="submit" variant="outline" disabled={busy}>{sender ? "Change address" : "Set up"}</Button>
          </form>
          {sender && (
            <>
              <p className="text-sm"><strong>{senderStatus[sender.status]}</strong> · {sender.local_part}@{sender.domain}</p>
              {sender.status !== "verified" && sender.records.length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">Copy each record to your domain’s DNS settings. It can take up to a day to work.</p>
                  <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="DNS records"><table className="w-full min-w-[36rem] text-left text-xs">
                    <thead className="text-muted-foreground"><tr>{["Type", "Name", "Value", "Priority", ""].map((name) => <th key={name} scope="col" className="py-1 pr-2">{name}</th>)}</tr></thead>
                    <tbody>{sender.records.map((record, index) => (
                      <tr key={index} className="border-t"><td className="py-1 pr-2">{record.type}</td><td className="select-all break-all py-1 pr-2">{record.name}</td><td className="max-w-64 select-all break-all py-1 pr-2">{record.value}</td><td className="py-1 pr-2">{record.priority}</td>
                        <td className="py-1"><Button type="button" size="icon" variant="ghost" aria-label={`Copy the value for ${record.name}`} onClick={() => void copyText("Value", record.value)}><Copy /></Button></td></tr>
                    ))}</tbody>
                  </table></div>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {sender.status !== "verified" && <Button disabled={busy} onClick={() => void run({ action: "check", domain: sender.domain }, (status) => senderStatus[status] + ".")}>{busy ? "Checking…" : "Check the records"}</Button>}
                {sender.status === "verified" && <Button variant="outline" disabled={busy} onClick={() => void run({ action: "test", domain: sender.domain }, () => "A test is on its way to your own email address.")}>Send me a test</Button>}
              </div>
            </>
          )}
          {message && <p role={message.error ? "alert" : "status"} className={`text-sm ${message.error ? "text-destructive" : "text-muted-foreground"}`}>{message.text}</p>}
        </>
      )}
    </section>
  );
}
