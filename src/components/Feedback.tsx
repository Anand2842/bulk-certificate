import { useId, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { List, Loading, Panel, Problem } from "@/components/support-ui";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { longDate } from "@/lib/usage";
import { errorMessage } from "@/lib/utils";

const places = { website: "Qertiva website", linkedin: "Qertiva on LinkedIn", instagram: "Qertiva on Instagram", sales: "Private sales presentations" };
type Place = keyof typeof places;
type Feedback = { last_at: string | null; permitted: { id: string; words: string; speaker: string; until: string }[] };
const askAgainAfter = 60 * 86_400_000;

async function loadFeedback(organizationId: string) {
  const { data, error } = await supabase.rpc("get_feedback", { _organization_id: organizationId });
  if (error) throw error;
  return data as unknown as Feedback;
}

/** Asked after a batch, at most once in 60 days. Permission to quote is asked separately, and only of people who were very happy. */
export function FeedbackCard({ organizationId }: { organizationId: string }) {
  const id = useId();
  const [score, setScore] = useState<number>();
  const [words, setWords] = useState("");
  const [saved, setSaved] = useState<string>();
  const [chosen, setChosen] = useState<Place[]>([]);
  const [logo, setLogo] = useState(false);
  const [speaker, setSpeaker] = useState("");
  const [state, setState] = useState<"ask" | "permission" | "thanks" | "permitted">("ask");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const before = useQuery({ queryKey: ["feedback", organizationId], staleTime: Infinity, queryFn: () => loadFeedback(organizationId) });
  if (!before.data || (before.data.last_at && Date.now() - Date.parse(before.data.last_at) < askAgainAfter)) return null;

  const run = async (event: FormEvent, action: () => Promise<void>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try { await action(); } catch (reason) { setError(errorMessage(reason, "Could not save this. Try again.")); } finally { setBusy(false); }
  };
  const send = (event: FormEvent) => run(event, async () => {
    if (score === undefined) return setError("Choose a number first.");
    const { data, error: failed } = await supabase.rpc("save_feedback", { _organization_id: organizationId, _score: score, _words: words });
    if (failed) throw failed;
    setSaved(data);
    setState(score >= 9 && words.trim() ? "permission" : "thanks");
  });
  const permit = (event: FormEvent) => run(event, async () => {
    if (!chosen.length) return setError("Tick at least one place, or choose “No, thanks”.");
    const { error: failed } = await supabase.rpc("set_testimonial_permission", { _feedback_id: saved!, _speaker: speaker, _places: chosen, _logo: logo });
    if (failed) throw failed;
    setState("permitted");
  });

  return (
    <section aria-label="Feedback" className="mx-auto max-w-2xl rounded-xl border p-4 text-left sm:p-5">
      {state === "ask" && (
        <form onSubmit={(event) => void send(event)} className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="font-semibold">How likely are you to recommend Qertiva to another institute?</legend>
            <div className="flex flex-wrap gap-1">
              {Array.from({ length: 11 }, (_, value) => (
                <label key={value} className="grid size-11 cursor-pointer place-items-center rounded-lg border text-sm font-semibold has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
                  <input type="radio" name={`${id}-score`} className="sr-only" checked={score === value} onChange={() => { setScore(value); setError(""); }} />{value}
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">0 is not at all likely. 10 is very likely.</p>
          </fieldset>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-words`}>What went well, and where did you get stuck? (optional)</Label>
            <Textarea id={`${id}-words`} value={words} maxLength={1000} rows={3} onChange={(event) => setWords(event.target.value)} />
            <p className="text-xs text-muted-foreground">Only the Qertiva team reads this. Please leave out recipients’ names.</p>
          </div>
          <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Send feedback</Button>
        </form>
      )}
      {state === "permission" && (
        <form onSubmit={(event) => void permit(event)} className="space-y-4">
          <div className="space-y-2">
            <h3 className="font-semibold">Thank you. May we quote you?</h3>
            <blockquote className="whitespace-pre-wrap break-words border-l-2 pl-3 text-sm">{words.trim()}</blockquote>
            <p className="text-sm text-muted-foreground">We would use these exact words with your name and your organisation’s name. Saying no changes nothing about your account.</p>
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-semibold">Where may we use them?</legend>
            {(Object.keys(places) as Place[]).map((place) => (
              <div key={place} className="flex items-center gap-2">
                <Checkbox id={`${id}-${place}`} checked={chosen.includes(place)} onCheckedChange={(on) => { setChosen(on ? [...chosen, place] : chosen.filter((other) => other !== place)); setError(""); }} />
                <Label htmlFor={`${id}-${place}`}>{places[place]}</Label>
              </div>
            ))}
          </fieldset>
          <div className="flex items-center gap-2">
            <Checkbox id={`${id}-logo`} checked={logo} onCheckedChange={(on) => setLogo(on === true)} />
            <Label htmlFor={`${id}-logo`}>You may also show our logo</Label>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-speaker`}>Your name and role, as they should appear</Label>
            <Input id={`${id}-speaker`} value={speaker} minLength={2} maxLength={120} required onChange={(event) => setSpeaker(event.target.value)} />
          </div>
          <p className="text-xs text-muted-foreground">Your permission lasts six months. You can withdraw it at any time on the Billing page.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Yes, you may use this</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => { setError(""); setState("thanks"); }}>No, thanks</Button>
          </div>
        </form>
      )}
      {state === "thanks" && <p role="status" className="text-sm">Thank you. Your feedback is with the Qertiva team.</p>}
      {state === "permitted" && <p role="status" className="text-sm">Thank you. You can withdraw this permission at any time on the Billing page.</p>}
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    </section>
  );
}

/** Quotes this organisation lets Qertiva use, each with a way to stop it. Shown even when feedback is switched off. */
export function PermittedQuotes() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const quotes = useQuery({
    queryKey: ["permitted-quotes", user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      const { data, error: failed } = await supabase.from("organization_members").select("organization_id").eq("user_id", user!.id).in("role", ["owner", "admin"]);
      if (failed) throw failed;
      return (await Promise.all(data.map(({ organization_id }) => loadFeedback(organization_id)))).flatMap(({ permitted }) => permitted);
    },
  });
  if (!quotes.data?.length) return null;
  const withdraw = async (id: string) => {
    setBusy(true);
    setError("");
    const { error: failed } = await supabase.rpc("set_testimonial_permission", { _feedback_id: id, _speaker: "", _places: [], _logo: false });
    if (failed) setError(errorMessage(failed, "Could not withdraw this. Try again."));
    else await queryClient.invalidateQueries({ queryKey: ["permitted-quotes"] });
    setBusy(false);
  };
  return (
    <section aria-labelledby="quotes-heading" className="workspace-panel mt-6">
      <h2 id="quotes-heading" className="border-b px-4 py-3 text-xl font-extrabold sm:px-5">Words we may quote</h2>
      <ul className="divide-y text-sm">
        {quotes.data.map((quote) => (
          <li key={quote.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="min-w-0 flex-1"><p className="whitespace-pre-wrap break-words">{quote.words}</p><p className="text-muted-foreground">{quote.speaker} · until {longDate(quote.until)}</p></div>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void withdraw(quote.id)}>Withdraw permission</Button>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="px-4 pb-3 text-sm text-destructive sm:px-5">{error}</p>}
    </section>
  );
}

type SupportFeedback = { id: string; org_name: string; score: number; words: string; created_at: string; ended: boolean;
  permission: { speaker: string; places: Place[]; logo: boolean; until: string } | null };

/** For support staff: what issuers said, and exactly what may be published. */
export function FeedbackPanel() {
  const feedback = useQuery({
    queryKey: ["support-feedback"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("support_feedback");
      if (error) throw error;
      return data as unknown as SupportFeedback[];
    },
  });
  return (
    <Panel title="Feedback">
      <p className="text-sm text-muted-foreground">Publish only what is marked “May be published”, word for word, and only in the places listed.</p>
      {feedback.isPending ? <Loading /> : feedback.isError ? <Problem error={feedback.error} /> : (
        <List empty="No feedback yet.">{feedback.data.map((entry) => (
          <li key={entry.id} className="space-y-1 py-3">
            <p className="break-words"><strong>{entry.score}/10</strong> · {entry.org_name} · {longDate(entry.created_at)}</p>
            {entry.words && <p className="whitespace-pre-wrap break-words">{entry.words}</p>}
            {entry.permission ? (
              <p className="break-words font-semibold">May be published as {entry.permission.speaker} until {longDate(entry.permission.until)}: {entry.permission.places.map((place) => places[place]).join(", ")}. {entry.permission.logo ? "Logo allowed." : "No logo."}</p>
            ) : <p className="text-muted-foreground">{entry.ended ? "Permission has ended. Take it down if it was published." : "Not for publishing."}</p>}
          </li>
        ))}</List>
      )}
    </Panel>
  );
}
