export type IssuerEmail = {
  id: string;
  email: string;
  org_name: string;
  kind: "lead" | "ending" | "monthly_report" | "scan_spike" | "scan_drop" | "delivery_problem" | "correction_request" | "offer_removed" | "offer_approved" | "email_suspended" | "sender_stopped" | "batch_copy";
  data: Record<string, string | number | null>;
};

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const oneLine = (value: unknown) => String(value ?? "").replace(/[\p{Cc}\s]+/gu, " ").trim().slice(0, 300);

/** Three numbers, and what each one is for. An institute with no offer and no enquiries is not shown a row of noughts. */
function reportNumbers(data: IssuerEmail["data"], n: (key: string) => string): [string, string, string][] {
  return data.offers
    ? [[n("leads"), "Enquiries", "People who asked about your offer. Call each one while they still remember asking."],
      [n("admitted"), "Admissions", "Enquiries you marked as admitted. Mark each one, so you can see which certificates bring students."],
      [n("scans"), "Scans", "Times a certificate was checked. Each person can see your offer, so keep it up to date."]]
    : [[n("issued"), "Issued", "Issue the next batch as soon as the course ends."],
      [n("scans"), "Scans", "Times a certificate was checked. Scan one yourself and see what an employer sees."],
      [n("shares"), "Shares", "Times someone pressed a share button. Ask the next batch to share theirs too."]];
}
/** How far the month's own certificates have got. Arrivals are left out when none is known, because the issuer may hand out the links. */
function reportPath(data: IssuerEmail["data"], n: (key: string) => string) {
  if (!Number(data.issued)) return "";
  const steps = [...(Number(data.delivered) ? [`${n("delivered")} arrived`] : []), `${n("opened")} opened`, `${n("shared")} shared`, `${n("checked")} scanned`];
  return `${Number(data.issued) === 1 ? "Of the certificate you issued" : `Of the ${n("issued")} certificates you issued`}: ${steps.slice(0, -1).join(", ")} and ${steps.at(-1)}.`;
}

/** Each email says what happened and the one thing to do about it. No recipient's or enquirer's details are in it. */
function words({ id, kind, data }: IssuerEmail): { subject: string; numbers?: [string, string, string][]; lines: string[]; button: string; path: string } {
  const n = (key: string) => Number(data[key] ?? 0).toLocaleString("en-IN");
  switch (kind) {
    case "lead": return { subject: "New enquiry from your verification page", lines: [`Someone asked about ${oneLine(data.headline)}.`, "Contact them soon, while they still remember asking."], button: "See the enquiry", path: "/dashboard?view=enquiries" };
    case "ending": return { subject: `${n("count")} certificates reach their end date in ${n("days")} days`, lines: ["You can extend them free. The QR code and certificate code stay the same.", "Their records can still be verified after the end date."], button: "See certificates", path: "/dashboard?view=certificates&ending=1" };
    case "monthly_report": return { subject: `Your certificates in ${oneLine(data.month)}`, numbers: reportNumbers(data, n), lines: [reportPath(data, n), oneLine(data.action)], button: "Open the full report", path: `/dashboard?view=reports&email=${id}` };
    case "scan_spike": return { subject: "Your certificates are being checked more than usual", lines: [`${n("today")} checks in the last day. ${Number(data.usual) ? `The usual number is about ${n("usual")}.` : "On most days there are none."}`, "A hiring drive or a shared post can be the reason. Look at which certificates were checked."], button: "See the checks", path: "/dashboard" };
    case "scan_drop": return { subject: "Your certificates are being checked much less than usual", lines: [`${n("week")} checks in the last 7 days. In each of the four weeks before, there were at least ${n("usual")}.`, "Scan one of your printed certificates. If your record opens, nothing is broken, and the next batch will bring checks back."], button: "See the checks", path: "/dashboard?view=reports" };
    case "delivery_problem": return { subject: "Some certificate emails did not arrive", lines: [`${n("failed")} of ${n("sent")} emails for ${oneLine(data.batch)} did not arrive.`, "Correct the addresses and send them again."], button: "See the batch", path: "/dashboard?view=batches" };
    case "correction_request": return { subject: "Someone asked you to correct a certificate", lines: [`About certificate ${oneLine(data.code)}.`, "Approve or decline the request. The person is told either way."], button: "See the request", path: "/dashboard" };
    case "offer_removed": return { subject: "Your offer was taken off the verification page", lines: [`Offer: ${oneLine(data.headline)}`, `Reason: ${oneLine(data.reason)}`, "You can ask us to look again."], button: "See the offer", path: "/dashboard?view=offers" };
    case "offer_approved": return { subject: "Your offer passed our check", lines: [`Offer: ${oneLine(data.headline)}`, "It can now show under the result when someone checks one of your certificates."], button: "See the offer", path: "/dashboard?view=offers" };
    case "sender_stopped": return { subject: "Your own sending address stopped working", lines: [`The DNS records for ${oneLine(data.address)} are missing or changed.`, "Certificate emails still go out, from our address, until this is fixed."], button: "See the records", path: "/dashboard?view=emails" };
    case "batch_copy": return { subject: `Certificates sent: ${oneLine(data.batch)}`, lines: [`${n("sent")} of ${n("total")} certificates in this batch were emailed. Each person got a private link to their own.`, "This is the only email you get for this batch."], button: "See the batch", path: "/dashboard?view=batches" };
    case "email_suspended": return { subject: "Your certificate emails are paused", lines: [`In 30 days, ${n("bounced")} of ${n("sent")} emails bounced and ${n("complained")} were reported as spam.`, "Certificates and verification still work. Contact support to start sending again."], button: "Open your dashboard", path: "/dashboard?view=batches" };
  }
}

export function issuerMessage(item: IssuerEmail, from: string, site: string, api = site) {
  const { subject, numbers = [], lines, button, path } = words(item);
  const link = `${site}${path}`;
  // The office has no account of its own, so it stops these emails with a link.
  const office = item.kind === "batch_copy";
  const why = office ? `Sent because ${oneLine(item.org_name)} asked for this address to hear when certificates go out. Stop these emails: ${site}/emails/${item.id}` : `Sent to the owner of ${oneLine(item.org_name)} on Qertiva. Choose which emails you get at ${site}/dashboard?view=emails`;
  return {
    from: `"Qertiva" <${from}>`,
    to: [item.email],
    subject: oneLine(subject),
    html: `<!doctype html><html lang="en"><body style="margin:0;background:#f4f4f2;font-family:Arial,Helvetica,sans-serif;color:#1c1c1c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px"><tr><td style="padding:32px">
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">${escapeHtml(subject)}</h1>
${numbers.map(([value, name, note]) => `<p style="margin:0 0 16px;font-size:14px;line-height:1.4;color:#555555"><strong style="font-size:28px;line-height:1.2;color:#1c1c1c">${value}</strong> <strong style="font-size:16px;color:#1c1c1c">${name}</strong><br>${escapeHtml(note)}</p>`).join("\n")}
${lines.filter(Boolean).map((line) => `<p style="margin:0 0 12px;font-size:16px;line-height:1.5">${escapeHtml(line)}</p>`).join("\n")}
<a href="${escapeHtml(link)}" style="display:inline-block;margin-top:12px;background:#111111;color:#ffffff;text-decoration:none;font-size:16px;font-weight:bold;padding:14px 24px;border-radius:8px">${button}</a>
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:#666666">${escapeHtml(why)}</p>
</td></tr></table></body></html>`,
    text: `${subject}\n\n${numbers.map(([value, name, note]) => `${name}: ${value}\n${note}\n\n`).join("")}${lines.filter(Boolean).join("\n")}\n\n${button}: ${link}\n\n${why}`,
    ...(office ? { headers: { "List-Unsubscribe": `<${api}/functions/v1/email-stop?id=${item.id}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
    tags: [{ name: "issuer_email", value: item.id }],
  };
}
