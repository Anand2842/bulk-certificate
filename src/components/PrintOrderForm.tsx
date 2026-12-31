import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { downloadPrintFile, printAssetPath, savePrintOrder, uploadPrintFile } from "@/lib/print-desk";
import { preflightPrintArtwork } from "@/lib/print-renderer";
import { defaultWorkspaceName } from "@/lib/workspace";
import type { Paper, PrintDetails, PrintOrder } from "@/lib/print-types";

const defaults: PrintDetails = {
  event_name: "", organizer: "", vendor_name: "", title: "Certificate of participation", event_date: "", due_date: "",
  paper: "a4", stock: "", quote: "", artwork_path: "", safe_mm: 8,
  name_y: 53, name_size: 34, name_color: "#172b2d", minimal: false, vendor_line: false,
};
const inputClass = "min-h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
type TextField = "event_name" | "organizer" | "vendor_name" | "title" | "event_date" | "due_date" | "stock" | "quote";

export function PrintOrderForm({ order, organizationId, vendorName, onSaved, onCancel }: {
  order?: PrintOrder;
  organizationId: string;
  vendorName: string;
  onSaved: (id: string) => void;
  onCancel: () => void;
}) {
  const [id] = useState(() => order?.id ?? crypto.randomUUID());
  const [details, setDetails] = useState<PrintDetails>(() => {
    if (!order) return { ...defaults, vendor_name: vendorName === defaultWorkspaceName ? "" : vendorName };
    return Object.fromEntries(Object.keys(defaults).map((key) => [key, order[key as keyof PrintDetails]])) as unknown as PrintDetails;
  });
  const [file, setFile] = useState<File | null>(null);
  const [preflight, setPreflight] = useState<Awaited<ReturnType<typeof preflightPrintArtwork>> | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const requiresConfirmation = preflight && (!preflight.bleed || (preflight.dpi !== null && preflight.dpi < 300));
  const set = <K extends keyof PrintDetails>(key: K, value: PrintDetails[K]) => {
    setDetails((current) => ({ ...current, [key]: value }));
    if (key === "paper") {
      setPreflight(null);
      setConfirmed(false);
    }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const source = file ?? await downloadPrintFile(details.artwork_path);
      const check = await preflightPrintArtwork(source, details.paper);
      setPreflight(check);
      if ((!check.bleed || (check.dpi !== null && check.dpi < 300)) && !confirmed) return;
      const checked: PrintDetails = { ...details, event_name: details.event_name.trim(), organizer: details.organizer.trim(), title: details.title.trim() };
      if (file) {
        checked.artwork_path = printAssetPath({ id, organization_id: organizationId }, "artwork", check.extension);
        await uploadPrintFile(checked.artwork_path, new Blob([file], { type: { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg" }[check.extension] }));
      }
      await savePrintOrder(id, organizationId, order?.revision ?? 0, checked);
      onSaved(id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this order.");
    } finally {
      setSaving(false);
    }
  };

  const text = (key: TextField, label: string, required = true, type = "text") => (
    <Label className="block space-y-2">
      <span>{label}</span>
      <Input type={type} value={details[key]} required={required} maxLength={160}
        onChange={(event) => set(key, event.target.value)} />
    </Label>
  );

  return (
    <form onSubmit={(event) => void save(event)} className="workspace-panel space-y-6 p-5 sm:p-7">
      <fieldset disabled={saving} className="space-y-6">
        <div>
          <h2 className="text-xl font-bold">Event details</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {text("event_name", "Event name")}
            {text("organizer", "Organiser")}
            {text("vendor_name", "Print vendor name")}
            {text("title", "Certificate title")}
            {text("stock", "Paper stock and finish", false)}
            {text("event_date", "Event date", true, "date")}
            {text("due_date", "Print deadline", true, "date")}
            {text("quote", "Offline quote or invoice reference", false)}
          </div>
        </div>
        <div className="border-t pt-5">
          <h2 className="text-xl font-bold">Artwork and print settings</h2>
          <p className="mt-1 text-sm text-muted-foreground">Upload one landscape PDF, PNG or JPEG with space for the name and lower-right QR. Use 3 mm bleed for edge-to-edge artwork.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Label className="block space-y-2">
              <span>{order ? "Replace artwork (optional)" : "Artwork"}</span>
              <Input type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" required={!order}
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null);
                  setConfirmed(false);
                  setPreflight(null);
                }} />
            </Label>
            <Label className="block space-y-2">
              <span>Paper size</span>
              <select className={inputClass} value={details.paper} onChange={(event) => set("paper", event.target.value as Paper)}>
                <option value="a4">A4 landscape</option>
                <option value="letter">US Letter landscape</option>
              </select>
            </Label>
            {([
              ["safe_mm", "Safe margin (mm)", 5, 25],
              ["name_y", "Name location from top (%)", 15, 80],
              ["name_size", "Name font size (pt)", 14, 72],
            ] as const).map(([key, label, min, max]) => (
              <Label key={key} className="block space-y-2">
                <span>{label}</span>
                <Input type="number" min={min} max={max} required value={details[key]}
                  onChange={(event) => set(key, Number(event.target.value))} />
              </Label>
            ))}
            <Label className="block space-y-2">
              <span>Name and serial colour</span>
              <Input type="color" value={details.name_color} onChange={(event) => set("name_color", event.target.value)} />
            </Label>
          </div>
          {requiresConfirmation && (
            <div className="mt-4 rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-foreground">
              {preflight.dpi !== null && preflight.dpi < 300 && <p>Artwork resolves to {preflight.dpi} dpi at print size. Supply 300 dpi artwork for sharper prints.</p>}
              {!preflight.bleed && <p>Artwork stops at the trim edge. Bleed will be white.</p>}
              <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)} /> Proceed with this artwork</label>
            </div>
          )}
        </div>
        <div className="space-y-3 border-t pt-5">
          <h2 className="text-xl font-bold">QR verification</h2>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={details.minimal}
            onChange={(event) => set("minimal", event.target.checked)} /> Hide attendee names on public verification</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={details.vendor_line}
            onChange={(event) => set("vendor_line", event.target.checked)} /> Show printed-by vendor on verification</label>
        </div>
      </fieldset>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={saving || Boolean(requiresConfirmation && !confirmed)}>{saving ? "Checking artwork…" : "Save order"}</Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>Cancel</Button>
      </div>
    </form>
  );
}

