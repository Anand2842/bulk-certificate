import { useEffect, useId, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, MessageCircle, Phone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { offerLink, whatsAppLink, type PublicOffer } from "@/lib/scan-offer";
import { errorMessage } from "@/lib/utils";
import { fillText, languageDate, verifyText, type LanguageCode } from "@/lib/verify-languages";

type Shown = { type: "introduction"; branded: boolean } | ({ type: "offer"; id: string; issuer: string } & PublicOffer);
type Props = { certificateId: string; status: string; issuer: string; language?: LanguageCode };

/**
 * What the issuer offers, under a finished result. Asked for only once the visitor reaches it, and silent if anything goes wrong:
 * it must never delay, cover or replace the answer. The database decides what may show. Every card says who it is from and can be closed.
 */
export default function ScanOffer({ certificateId, status, issuer, language = "en" }: Props) {
  const text = verifyText(language).offer;
  const ended = status === "ended" || status === "expired";
  const [hidden, setHidden] = useState(false);
  const queryClient = useQueryClient();
  const queryKey = ["scan-offer", certificateId, status]; // a certificate can end while its page is open
  const { data: offer } = useQuery({
    queryKey,
    enabled: status === "active" || ended,
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchInterval: ({ state }) => state.data?.type === "offer" ? 30_000 : false, // an offer that is taken down also leaves the pages that are already open
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_scan_offer", { _certificate_id: certificateId });
      // A dropped connection is not a takedown: keep what is there, for someone may be filling it in.
      return (error ? queryClient.getQueryData<Shown | null>(queryKey) ?? null : data) as unknown as Shown | null;
    },
  });
  const { data: renewable } = useQuery({
    queryKey: ["can-renew", certificateId],
    enabled: ended && offer === null,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => (await supabase.rpc("can_request_renewal", { _certificate_id: certificateId })).data ?? false,
  });
  const offerId = offer?.type === "offer" ? offer.id : undefined;
  const key = offer ? `offer-hidden:${offerId ?? "introduction"}` : renewable ? `offer-hidden:renewal:${certificateId}` : undefined;
  const visible = Boolean(key && !hidden && !localStorage.getItem(key));
  const counted = visible && Boolean(offer); // asking for a renewal is not an offer
  const log = (event: "shown" | "pressed" | "hidden") => {
    void supabase.rpc("log_scan_offer", { _certificate_id: certificateId, _event: event, _offer_id: offerId }).then(() => {});
  };

  useEffect(() => {
    if (counted) void supabase.rpc("log_scan_offer", { _certificate_id: certificateId, _event: "shown", _offer_id: offerId }).then(() => {});
  }, [counted, certificateId, offerId]);

  if (!visible) return null;
  const hide = () => { setHidden(true); localStorage.setItem(key!, "1"); if (offer) log("hidden"); };
  if (!offer) {
    return (
      <section aria-labelledby="renewal-heading" className="space-y-3 rounded-xl border p-4">
        <SlotHeader from={issuer} language={language} onHide={hide} />
        <h2 id="renewal-heading" className="font-bold">{text.renew}</h2>
        <p className="text-sm text-muted-foreground">{fillText(text.renewLine, { issuer })}</p>
        <LeadForm issuer={issuer} language={language} onSend={async (lead) => {
          const { error } = await supabase.rpc("request_renewal", { _certificate_id: certificateId, ...lead });
          if (error) throw error;
        }} />
      </section>
    );
  }
  if (offer.type === "introduction") {
    return <Introduction branded={offer.branded} language={language} campaign={certificateId} onPress={() => log("pressed")} onHide={hide} />;
  }
  return (
    <OfferCard key={offer.id} offer={offer} issuer={offer.issuer} language={language} onHide={hide} onPress={() => log("pressed")}
      campaign={offer.id}
      onSend={async (lead) => {
        const { error } = await supabase.rpc("submit_scan_lead", { _certificate_id: certificateId, _offer_id: offer.id, ...lead });
        if (error) throw error;
      }}
      onReport={async (reason, detail) => {
        const { error } = await supabase.rpc("report_scan_offer", { _certificate_id: certificateId, _offer_id: offer.id, _reason: reason, _detail: detail });
        if (error) throw error;
      }} />
  );
}

function SlotHeader({ from, language = "en", onHide }: { from: string; language?: LanguageCode; onHide?: () => void }) {
  const text = verifyText(language).offer;
  return (
    <div className="flex items-start justify-between gap-2">
      <p className="break-words text-xs font-semibold text-muted-foreground">{fillText(text.from, { issuer: from })}</p>
      <Button variant="ghost" size="icon" className="-mr-2 -mt-2 shrink-0" aria-label={text.hide} onClick={onHide}><X /></Button>
    </div>
  );
}

/** What shows where the issuer has no offer. Free and Starter: Qertiva's card, with a way to sign up. From Growth upwards: one plain line that does not name Qertiva, and the issuer can hide it. */
export function Introduction({ branded, language = "en", campaign, onPress, onHide }: {
  branded: boolean; language?: LanguageCode; campaign: string; onPress?: () => void; onHide?: () => void;
}) {
  const text = verifyText(language).offer;
  const source = `utm_source=certificate&utm_medium=verification_page&utm_campaign=${campaign}`; // index.html keeps it until the sign-up
  if (branded) {
    return (
      <section aria-label={fillText(text.from, { issuer: "Qertiva" })} className="space-y-3 rounded-xl border p-4 text-left text-sm">
        <SlotHeader from="Qertiva" language={language} onHide={onHide} />
        <p>{fillText(text.introduction, { count: "100" })}</p>
        <Button asChild variant="outline"><a href={`/login?mode=signup&${source}`} target="_blank" rel="noopener" onClick={onPress}>{text.join}</a></Button>
      </section>
    );
  }
  return (
    <p className="flex items-center justify-between gap-2 rounded-xl border px-4 py-2 text-sm">
      <a href={`/?${source}`} onClick={onPress} className="underline-offset-2 hover:underline">{fillText(text.introductionPlain, { count: "100" })}</a>
      <Button variant="ghost" size="icon" aria-label={text.hide} onClick={onHide}><X /></Button>
    </p>
  );
}

/** Also the preview in the offer editor, where nothing is sent. */
export function OfferCard({ offer, issuer, language = "en", campaign, onHide, onPress, onSend, onReport }: {
  offer: PublicOffer; issuer: string; language?: LanguageCode; campaign?: string;
  onHide?: () => void; onPress?: () => void; onSend?: SendLead; onReport?: (reason: string, detail: string) => Promise<void>;
}) {
  const text = verifyText(language).offer;
  const [open, setOpen] = useState(false);
  const heading = useId();
  const facts = [offer.fee, offer.starts_on && fillText(text.starts, { date: languageDate(offer.starts_on, language) }), offer.city].filter(Boolean);
  const press = (label: string, href: string, icon: JSX.Element) => (
    <Button asChild variant="outline"><a href={onPress ? href : undefined} target="_blank" rel="noopener noreferrer nofollow" onClick={onPress}>{icon} {label}</a></Button>
  );
  return (
    <section aria-labelledby={heading} className="space-y-3 rounded-xl border p-4 text-left">
      <SlotHeader from={issuer} language={language} onHide={onHide} />
      {offer.image_url && <img src={offer.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="max-h-48 w-full rounded-lg object-cover" />}
      <div>
        <h2 id={heading} className="break-words font-bold">{offer.headline}</h2>
        {offer.line && <p className="mt-1 break-words text-sm text-muted-foreground">{offer.line}</p>}
        {facts.length > 0 && <p className="mt-1 break-words text-sm font-medium">{facts.join(" · ")}</p>}
      </div>
      {offer.action === "whatsapp" && press("WhatsApp", whatsAppLink(offer.phone ?? "", offer.headline), <MessageCircle />)}
      {offer.action === "call" && press(text.call, `tel:+${offer.phone}`, <Phone />)}
      {offer.action === "link" && press(text.more, offerLink(offer.url ?? "", campaign), <ArrowUpRight />)}
      {offer.action === "form" && (open
        ? <LeadForm issuer={issuer} language={language} onSend={onSend} />
        : <Button variant="outline" onClick={() => { setOpen(true); onPress?.(); }}>{text.details}</Button>)}
      <ReportOffer text={text} onReport={onReport} />
    </section>
  );
}

type SendLead = (lead: { _name: string; _phone: string; _consent: string; _website: string }) => Promise<void>;

function LeadForm({ issuer, language = "en", onSend }: { issuer: string; language?: LanguageCode; onSend?: SendLead }) {
  const text = verifyText(language).offer;
  const consent = fillText(text.consent, { issuer });
  const id = useId();
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onSend) return;
    const form = new FormData(event.currentTarget);
    setState("sending");
    setError("");
    try {
      await onSend({ _name: String(form.get("name")), _phone: String(form.get("phone")), _consent: consent, _website: String(form.get("website")) });
      setState("sent");
    } catch (failure) {
      setError(errorMessage(failure, text.failed));
      setState("idle");
    }
  }

  if (state === "sent") return <p role="status" className="text-sm font-semibold">{text.sent}</p>;
  return (
    <form className="space-y-3" onSubmit={(event) => void send(event)}>
      <div className="space-y-1.5"><Label htmlFor={`${id}-name`}>{text.name}</Label><Input id={`${id}-name`} name="name" required maxLength={100} autoComplete="name" /></div>
      <div className="space-y-1.5"><Label htmlFor={`${id}-phone`}>{text.mobile}</Label><Input id={`${id}-phone`} name="phone" type="tel" inputMode="tel" required maxLength={20} autoComplete="tel" /></div>
      {/* People never see this. Programs that fill in every box do. */}
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] size-px" />
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" required className="mt-1" /> <span className="min-w-0 break-words">{consent}</span></label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={state === "sending"}>{text.send}</Button>
    </form>
  );
}

function ReportOffer({ text, onReport }: { text: ReturnType<typeof verifyText>["offer"]; onReport?: (reason: string, detail: string) => Promise<void> }) {
  const [state, setState] = useState<"idle" | "sent">("idle");
  const [error, setError] = useState("");
  const id = useId();
  if (state === "sent") return <p role="status" className="text-xs text-muted-foreground">{text.thanks}</p>;
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer">{text.report}</summary>
      <form className="mt-2 space-y-2" onSubmit={async (event) => {
        event.preventDefault();
        if (!onReport) return;
        const form = new FormData(event.currentTarget);
        try {
          await onReport(String(form.get("reason")), String(form.get("detail")));
          setState("sent");
        } catch (failure) {
          setError(errorMessage(failure, text.failed));
        }
      }}>
        <Label htmlFor={`${id}-reason`} className="text-xs">{text.wrong}</Label>
        <select id={`${id}-reason`} name="reason" className="h-10 w-full rounded-lg border border-input bg-card px-2 text-sm text-foreground">
          {Object.entries(text.reasons).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
        <Input name="detail" maxLength={500} aria-label={text.anything} placeholder={text.anything} />
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <Button type="submit" size="sm" variant="outline">{text.report}</Button>
      </form>
    </details>
  );
}
