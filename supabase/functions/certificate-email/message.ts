import { deliveryText } from "../_shared/delivery-languages.ts";
import { fillText, shownLanguage, type LanguageCode } from "../_shared/languages.ts";

export interface QueuedEmail {
  id: string;
  email: string;
  reply_to: string | null;
  recipient_name: string;
  recipient_token: string;
  code: string;
  corrected?: boolean;
  org_name: string;
  org_logo_url: string | null;
  color: string | null;
  /** False from the Growth plan upwards: the email then names only the issuer. */
  show_qertiva?: boolean;
  kind?: "certificate" | "unopened" | "share" | "ending" | "request_declined";
  days_left?: number | null;
  valid_until?: string | null;
  /** The issuer's answer to a correction request. */
  note?: string | null;
  cc?: string | null;
  /** The issuer's own address, once its domain is verified. */
  sender?: string | null;
  /** The language the certificate was issued in. */
  language?: string | null;
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const oneLine = (value: string) => value.replace(/[\p{Cc}\s]+/gu, " ").trim();

const day = (value: string, language: LanguageCode) => new Date(value)
  .toLocaleDateString(language === "en" ? "en-GB" : `${language}-IN-u-nu-latn`, { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

function wording(item: QueuedEmail, language: LanguageCode) {
  const text = deliveryText(language);
  if (item.kind === "unopened") return text.reminder;
  if (item.kind === "share") return text.share;
  if (item.kind === "ending" && item.valid_until) return text.expiry;
  if (item.kind === "request_declined") return item.note ? { ...text.declined, body: `${text.declined.body} ${text.note}` } : text.declined;
  return item.corrected ? text.corrected : text.certificate;
}

/** One recipient's email. `from` is the bare sending address; the issuer's name goes in front of it. `api` is where the functions answer; a preview leaves it out. */
export function certificateMessage(item: QueuedEmail, from: string, site: string, api = site) {
  const issuer = oneLine(item.org_name).slice(0, 80);
  const link = `${site}/c/${item.recipient_token}`;
  const color = /^#[0-9a-f]{6}$/i.test(item.color ?? "") ? item.color! : "#111111";
  // White text needs a dark enough button.
  const [red, green, blue] = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  const button = 0.299 * red + 0.587 * green + 0.114 * blue > 150 ? "#111111" : color;
  const logo = /^https:\/\//.test(item.org_logo_url ?? "")
    ? `<img src="${escapeHtml(item.org_logo_url!)}" alt="${escapeHtml(issuer)}" height="48" style="display:block;max-width:200px;height:48px;width:auto;margin:0 0 24px">` : "";
  const language = shownLanguage(item.language);
  const text = deliveryText(language);
  const words = wording(item, language);
  const values = { name: oneLine(item.recipient_name), issuer, code: item.code, note: oneLine(item.note ?? ""), date: item.valid_until ? day(item.valid_until, language) : "" };
  const safe = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, escapeHtml(value)]));
  // This email's own ID, so the link stops the address it went to even if the issuer corrects it later.
  const stop = `${site}/emails/${item.id}`;

  const branded = item.show_qertiva !== false;
  const sentBy = branded ? text.sentBy : text.sentFor;

  return {
    from: `"${issuer.replace(/["\\<>]/g, "")}${branded ? " via Qertiva" : ""}" <${item.sender ?? from}>`,
    to: [item.email],
    ...(item.cc ? { cc: [item.cc] } : {}),
    ...(item.reply_to ? { reply_to: item.reply_to } : {}),
    subject: fillText(words.subject, values),
    // Gmail and Yahoo show their own unsubscribe button from these. Opening the address leads to the page above.
    // An email with a copy has no such button: the office would stop the recipient's emails with it.
    headers: item.cc ? { "List-Unsubscribe": `<${stop}>` } : {
      "List-Unsubscribe": `<${api}/functions/v1/email-stop?id=${item.id}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
    html: `<!doctype html><html lang="${language}"><body style="margin:0;background:#f4f4f2;font-family:Arial,Helvetica,sans-serif;color:#1c1c1c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px"><tr><td style="padding:32px">
${logo}<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">${words.heading}</h1>
<p style="margin:0 0 24px;font-size:16px;line-height:1.5">${fillText(text.hello, safe)} ${fillText(words.body, safe)}</p>
<a href="${link}" style="display:inline-block;background:${button};color:#ffffff;text-decoration:none;font-size:16px;font-weight:bold;padding:14px 24px;border-radius:8px">${words.button}</a>
<p style="margin:24px 0 0;font-size:14px;line-height:1.5;color:#555555">${fillText(text.code, safe)}</p>
<p style="margin:8px 0 0;font-size:14px;line-height:1.5;color:#555555">${text.private}</p>
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:#666666">${fillText(sentBy, safe)} ${text.ignore} <a href="${stop}" style="color:#666666">${fillText(text.stop, safe)}</a></p>
</td></tr></table></body></html>`,
    text: fillText(`${text.hello}\n\n${words.body}\n{link}\n\n${text.code}\n${text.private}\n\n${sentBy} ${text.ignore}\n${text.stop}: {stop}`, { ...values, link, stop }),
    tags: [{ name: "certificate_email", value: item.id }],
  };
}
