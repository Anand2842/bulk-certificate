import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { suggestName } from "@/lib/transliterate";
import { languages, type IndianLanguage } from "../../supabase/functions/_shared/languages.ts";

const offered = languages.filter(({ code, signedOff }) => signedOff && code !== "en");

/** Offers an Indian-script spelling of a typed name. It changes nothing until the issuer presses the button. */
export function NameSuggestion({ name, onUse, choices = offered }: { name: string; onUse: (name: string) => void; choices?: typeof languages }) {
  const [code, setCode] = useState("");
  const suggestion = code ? suggestName(name, code as IndianLanguage) : "";
  if (!choices.length || !/[a-z]{2}/i.test(name)) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Label htmlFor="name-script">Write this name in</Label>
      <select id="name-script" value={code} onChange={(event) => setCode(event.target.value)} className="h-9 rounded-lg border border-input bg-card px-2 text-sm">
        <option value="">English letters</option>
        {choices.map((language) => <option key={language.code} value={language.code}>{language.nativeName}</option>)}
      </select>
      {suggestion && (
        <>
          <Button type="button" size="sm" variant="outline" lang={code} onClick={() => onUse(suggestion)}>Use {suggestion}</Button>
          <p className="basis-full text-muted-foreground">This is only a suggestion. Check the spelling with the recipient, and edit it after you press Use.</p>
        </>
      )}
    </div>
  );
}

const pageSize = 50;

/** The same for a spreadsheet, 50 names at a time, so every spelling is on screen before it is used. `onUse` gets old name to new name. */
export function NameListSuggestion({ names, onUse, choices = offered }: { names: string[]; onUse: (changes: Map<string, string>) => void; choices?: typeof languages }) {
  const [code, setCode] = useState("");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const waiting = [...new Set(names)].filter((name) => /[a-z]{2}/i.test(name) && !done.has(name));
  if (!choices.length || (!waiting.length && !done.size)) return null;
  const shown = (code ? waiting.slice(0, pageSize) : []).map((name) => ({ name, value: edits[name] ?? suggestName(name, code as IndianLanguage) }));

  function use() {
    const changes = new Map(shown.map(({ name, value }) => [name, value.trim()]));
    setDone(new Set([...done, ...changes.values()])); // a name kept in English is not offered again
    setEdits({});
    onUse(changes);
  }

  return (
    <fieldset className="grid gap-3">
      <legend className="mb-3 text-lg font-bold">Write names in an Indian language (optional)</legend>
      <select aria-label="Language for names" value={code} onChange={(event) => { setCode(event.target.value); setEdits({}); }}
        className="h-10 w-fit rounded-lg border border-input bg-card px-3 text-sm">
        <option value="">Keep names as they are</option>
        {choices.map((language) => <option key={language.code} value={language.code}>{language.nativeName}</option>)}
      </select>
      {code && !waiting.length && <p role="status" className="text-sm text-muted-foreground">Every name has been checked.</p>}
      {code && waiting.length > 0 && (
        <>
          <p className="text-sm text-muted-foreground">These are only suggestions. Check each spelling and correct it here. To keep a name in English, type it back.</p>
          <div className="grid max-h-96 gap-2 overflow-y-auto rounded-lg border p-3">
            {shown.map(({ name, value }) => (
              <label key={name} className="grid items-center gap-1 text-sm sm:grid-cols-2">
                <span className="break-words">{name}</span>
                <Input lang={code} value={value} onChange={(event) => setEdits((previous) => ({ ...previous, [name]: event.target.value }))} />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" disabled={shown.some(({ value }) => !value.trim())} onClick={use}>
              I have checked {shown.length === 1 ? "this name" : `these ${shown.length} names`}. Use {shown.length === 1 ? "it" : "them"}
            </Button>
            {waiting.length > shown.length && <span className="text-sm text-muted-foreground">{(waiting.length - shown.length).toLocaleString("en-IN")} more after these</span>}
          </div>
        </>
      )}
    </fieldset>
  );
}
