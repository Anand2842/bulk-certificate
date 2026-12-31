import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Copy } from "lucide-react";
import { copyText } from "@/components/LinkedInShare";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { callFunction } from "@/lib/edge-function";
import { longDate } from "@/lib/usage";
import { errorMessage } from "@/lib/utils";

type Overview = {
  allowed: boolean; crm: { provider: string; problem: string | null } | null;
  webhooks: { id: string; url: string; events: string[]; stopped: boolean }[];
  keys: { id: string; name: string; ending: string; last_used_at: string | null }[];
  recent: { id: string; event: string; status: string; attempts: number; detail: string | null; created_at: string }[];
};
const events = { "lead.created": "New enquiry", "lead.updated": "Enquiry changed", "certificate.expiring": "Certificate about to end", "certificate.expired": "Certificate ended", "certificate.extended": "Certificate extended" };
const apiAddress = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/api`;

/** Sends what happens here to the issuer's other systems. Growth plan upwards. */
export default function Connections({ organizationId }: { organizationId: string }) {
  const [params] = useSearchParams();
  const [url, setUrl] = useState("");
  const [chosen, setChosen] = useState<string[]>(["lead.created"]);
  const [keyName, setKeyName] = useState("");
  const [secret, setSecret] = useState<{ label: string; value: string }>();
  const [error, setError] = useState("");
  const overview = useQuery({
    queryKey: ["connections", organizationId],
    queryFn: async () => {
      const { data, error: failure } = await supabase.rpc("list_connections", { _organization_id: organizationId });
      if (failure) throw failure;
      if (!data) throw new Error("Only workspace admins can open this.");
      return data as unknown as Overview;
    },
  });
  if (overview.isPending) return <p role="status" className="workspace-panel p-6 text-sm text-muted-foreground">Loading connections…</p>;
  if (overview.isError) return <p role="alert" className="workspace-panel p-6 text-sm">{errorMessage(overview.error, "Could not load connections.")} <Button variant="outline" size="sm" onClick={() => void overview.refetch()}>Try again</Button></p>;
  const { allowed, webhooks, keys, crm, recent } = overview.data;
  if (!allowed) return <p className="workspace-panel p-6 text-sm">Connections come with the Growth plan.</p>;

  async function run<T>(action: () => PromiseLike<{ data: T; error: unknown }>) {
    setError("");
    const { data, error: failure } = await action();
    if (failure) setError(errorMessage(failure, "Could not save. Try again."));
    void overview.refetch();
    return failure ? null : data;
  }
  async function addWebhook(event: FormEvent) {
    event.preventDefault();
    const value = await run(() => supabase.rpc("add_webhook", { _organization_id: organizationId, _url: url, _events: chosen }));
    if (value) { setSecret({ label: "Signing secret", value }); setUrl(""); }
  }
  async function addKey(event: FormEvent) {
    event.preventDefault();
    const value = await run(() => supabase.rpc("add_api_key", { _organization_id: organizationId, _name: keyName }));
    if (value) { setSecret({ label: "API key", value }); setKeyName(""); }
  }
  async function connectZoho() {
    setError("");
    try {
      window.location.href = (await callFunction<{ url: string }>("crm-connect", { organizationId }, "Could not start. Try again.")).url;
    } catch (failure) {
      setError(errorMessage(failure, "Could not start. Try again."));
    }
  }
  const remove = (kind: "webhook" | "key" | "crm", id?: string) => run(() => supabase.rpc("remove_connection", { _organization_id: organizationId, _kind: kind, _id: id }));

  return (
    <div className="space-y-5 text-sm">
      {params.get("crm") === "failed" && <p role="alert" className="workspace-panel p-4">Zoho was not connected. Try again, and choose Accept on Zoho’s page.</p>}
      {params.get("crm") === "connected" && crm && <p role="status" className="workspace-panel p-4">Zoho is connected.</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {secret && (
        <div role="status" className="workspace-panel space-y-2 p-4">
          <p className="font-bold">{secret.label}</p>
          <p>Copy it now. It is shown only once, and we cannot show it again.</p>
          <p className="flex items-center gap-2"><code className="min-w-0 select-all break-all rounded bg-muted px-2 py-1">{secret.value}</code>
            <Button size="icon" variant="ghost" aria-label={`Copy the ${secret.label.toLowerCase()}`} onClick={() => void copyText(secret.label, secret.value)}><Copy /></Button></p>
          <Button size="sm" variant="outline" onClick={() => setSecret(undefined)}>I have copied it</Button>
        </div>
      )}
      <section aria-labelledby="crm-heading" className="workspace-panel space-y-3 p-4 sm:p-5">
        <div><h2 id="crm-heading" className="text-lg font-extrabold">Zoho CRM</h2><p className="text-muted-foreground">Every new enquiry becomes a lead in your Zoho account.</p></div>
        {crm ? <p className="flex flex-wrap items-center gap-3">{crm.problem ? <span role="alert" className="text-destructive">{crm.problem}</span> : <span>Connected.</span>}
          {crm.problem && <Button size="sm" onClick={() => void connectZoho()}>Connect again</Button>}<Button size="sm" variant="outline" onClick={() => void remove("crm")}>Disconnect</Button></p>
          : <Button variant="outline" onClick={() => void connectZoho()}>Connect Zoho</Button>}
      </section>
      <section aria-labelledby="webhooks-heading" className="workspace-panel space-y-3 p-4 sm:p-5">
        <div><h2 id="webhooks-heading" className="text-lg font-extrabold">Webhooks</h2><p className="text-muted-foreground">We send a message to your address when something happens. You can have five.</p></div>
        <ul className="divide-y">{webhooks.map((hook) => (
          <li key={hook.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0"><p className="break-all font-medium">{hook.url}</p><p className="text-xs text-muted-foreground">{hook.events.map((event) => events[event as keyof typeof events]).join(", ")}</p>
              {hook.stopped && <p className="text-xs text-destructive">Stopped after ten messages in a row failed.</p>}</div>
            <div className="flex gap-1">{hook.stopped && <Button size="sm" onClick={() => void run(() => supabase.rpc("restart_webhook", { _id: hook.id }))}>Start again</Button>}
              <Button size="sm" variant="outline" aria-label={`Remove ${hook.url}`} onClick={() => void remove("webhook", hook.id)}>Remove</Button></div>
          </li>
        ))}</ul>
        <form className="space-y-3 border-t pt-3" onSubmit={(event) => void addWebhook(event)}>
          <div className="space-y-1.5"><Label htmlFor="webhook-url">Address</Label><Input id="webhook-url" type="url" required placeholder="https://" value={url} onChange={(event) => setUrl(event.target.value)} /></div>
          <fieldset className="flex flex-wrap gap-x-4 gap-y-2"><legend className="sr-only">Send when</legend>{Object.entries(events).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2"><input type="checkbox" checked={chosen.includes(value)} onChange={(event) => setChosen(event.target.checked ? [...chosen, value] : chosen.filter((item) => item !== value))} /> {label}</label>
          ))}</fieldset>
          <Button type="submit" variant="outline" disabled={!chosen.length}>Add webhook</Button>
        </form>
        {recent.length > 0 && <details><summary className="cursor-pointer font-semibold">Latest messages</summary>
          <ul className="mt-2 divide-y text-xs">{recent.map((item) => <li key={item.id} className="py-1.5">{events[item.event as keyof typeof events] ?? item.event} · {item.status} · {new Date(item.created_at).toLocaleString("en-IN")}{item.detail && ` · ${item.detail}`}</li>)}</ul></details>}
      </section>
      <section aria-labelledby="keys-heading" className="workspace-panel space-y-3 p-4 sm:p-5">
        <div><h2 id="keys-heading" className="text-lg font-extrabold">API keys</h2>
          <p className="text-muted-foreground">Read your numbers and enquiries from your own programs: <code className="break-all">GET {apiAddress}/stats</code> or <code>/leads</code>. The Institute plan adds <code>/certificates</code>. Send the key as a Bearer token, up to 60 times a minute.</p></div>
        <ul className="divide-y">{keys.map((key) => (
          <li key={key.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><div className="min-w-0"><p className="break-words font-medium">{key.name}</p><p className="text-xs text-muted-foreground">Ends in {key.ending} · {key.last_used_at ? `last used ${longDate(key.last_used_at)}` : "never used"}</p></div>
            <Button size="sm" variant="outline" aria-label={`Remove ${key.name}`} onClick={() => void remove("key", key.id)}>Remove</Button></li>
        ))}</ul>
        <form className="flex flex-wrap items-end gap-2 border-t pt-3" onSubmit={(event) => void addKey(event)}>
          <div className="min-w-0 flex-1 space-y-1.5"><Label htmlFor="key-name">What is it for?</Label><Input id="key-name" required maxLength={60} placeholder="Our website" value={keyName} onChange={(event) => setKeyName(event.target.value)} /></div>
          <Button type="submit" variant="outline">Make a key</Button>
        </form>
      </section>
    </div>
  );
}
