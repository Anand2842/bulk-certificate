import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/utils";

export const Panel = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title} className="workspace-panel space-y-3 p-4 sm:p-5"><h2 className="text-lg font-extrabold">{title}</h2>{children}</section>
);
export const Loading = () => <p role="status" className="text-sm text-muted-foreground">Loading…</p>;
export const Problem = ({ error }: { error: unknown }) => <p role="alert" className="text-sm text-destructive">{errorMessage(error, "Could not load this. Try again.")}</p>;
export const List = ({ empty, children }: { empty: string; children: ReactNode[] }) =>
  children.length ? <ul className="max-h-80 divide-y overflow-auto text-sm">{children}</ul> : <p className="text-sm text-muted-foreground">{empty}</p>;

/** Every change asks for a reason. A repeated press reuses the request ID, so it counts once. */
export function ChangeForm({ label, danger, noReason, children, onSubmit }: {
  label: string;
  danger?: boolean;
  noReason?: boolean;
  children?: ReactNode;
  onSubmit: (reason: string, requestId: string, form: FormData) => Promise<string>;
}) {
  const request = useRef(crypto.randomUUID());
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    setBusy(true);
    try {
      setMessage({ text: await onSubmit(String(form.get("reason")), request.current, form) });
      request.current = crypto.randomUUID();
      element.reset();
      await queryClient.invalidateQueries({ predicate: ({ queryKey }) => String(queryKey[0]).startsWith("support-") });
    } catch (error) {
      setMessage({ text: errorMessage(error, "Could not save this change."), error: true });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {children}
        {!noReason && <Input name="reason" aria-label="Reason" placeholder="Reason" minLength={3} maxLength={500} required className="min-w-48 flex-1" />}
        <Button type="submit" variant={danger ? "destructive" : "outline"} disabled={busy}>{busy && <Loader2 className="animate-spin" />} {label}</Button>
      </div>
      {message && <p role={message.error ? "alert" : "status"} className={`text-sm ${message.error ? "text-destructive" : "text-muted-foreground"}`}>{message.text}</p>}
    </form>
  );
}
export const selectStyle = "h-11 rounded-lg border bg-card px-3 text-sm";
