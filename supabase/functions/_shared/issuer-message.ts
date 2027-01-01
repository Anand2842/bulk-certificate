export type IssuerEmail = {
  id: string;
  email: string;
  org_name: string;
  kind: "lead" | "ending" | "monthly_report" | "scan_spike" | "delivery_problem" | "correction_request" | "offer_removed" | "email_suspended" | "sender_stopped" | "batch_copy";
  data: Record<string, string | number | null>;
};

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const oneLine = (value: unknown) => String(value ?? "").replace(/[\p{Cc}\s]+/gu, " ").trim().slice(0, 300);

/** Each email says what happened and the one thing to do about it. No recipient's or enquirer's details are in it. */
function words({ kind, data }: IssuerEmail): { subject: string; lines: string[]; button: string; path: string } {
  const n = (key: string) => Number(data[key] ?? 0).toLocaleString("en-IN");
  switch (kind) {
    case "lead": return { subject: "New enquiry from your verification page", lines: [`Someone asked about ${oneLine(data.headline)}.`, "Contact them soon, while they still remember asking."], button: "See the enquiry", path: "/dashboard?view=enquiries" };
    case "ending": return { subject: `${n("count")} certificates reach their end date in ${n("days")} days`, lines: ["You can extend them free. The QR code and certificate code stay the same.", "Their records can still be verified after the end date."], button: "See certificates", path: "/dashboard?view=certificates&ending=1" };
    case "monthly_report": return { subject: `Your certificates in ${oneLine(data.month)}`, lines: [`Issued: ${n("issued")}`, `Checks: ${n("scans")}`, `Enquiries: ${n("leads")}`, oneLine(data.action)], button: "Open the full report", path: "/dashboard" };
    case "scan_spike": return { subject: "Your certificates are being checked more than usual", lines: [`${n("today")} checks in the last day. The usual number is about ${n("usual")}.`, "A hiring drive or a shared post can be the reason. Look at which certificates were checked."], button: "See the checks", path: "/dashboard" };
    case "delivery_problem": return { subject: "Some certificate emails did not arrive", lines: [`${n("failed")} of ${n("sent")} emails for ${oneLine(data.batch)} did not arrive.`, "Correct the addresses and send them again."], button: "See the batch", path: "/dashboard?view=batches" };
    case "correction_request": return { subject: "Someone asked you to correct a certificate", lines: [`About certificate ${oneLine(data.code)}.`, "Approve or decline the request. The person is told either way."], button: "See the request", path: "/dashboard" };
    case "offer_removed": return { subject: "Your offer was taken off the verification page", lines: [`Offer: ${oneLine(data.headline)}`, `Reason: ${oneLine(data.reason)}`, "You can ask us to look again."], button: "See the offer", path: "/dashboard?view=offers" };
    case "sender_stopped": return { subject: "Your own sending address stopped working", lines: [`The DNS records for ${oneLine(data.address)} are missing or changed.`, "Certificate emails still go out, from our address, until this is fixed."], button: "See the records", path: "/dashboard?view=emails" };
    case "batch_copy": return { subject: `Certificates sent: ${oneLine(data.batch)}`, lines: [`${n("sent")} of ${n("total")} certificates in this batch were emailed. Each person got a private link to their own.`, "This is the only email you get for this batch."], button: "See the batch", path: "/dashboard?view=batches" };
    case "email_suspended": return { subject: "Your certificate emails are paused", lines: [`In 30 days, ${n("bounced")} of ${n("sent")} emails bounced and ${n("complained")} were reported as spam.`, "Certificates and verification still work. Contact support to start sending again."], button: "Open your dashboard", path: "/dashboard?view=batches" };
  }
}

export function issuerMessage(item: IssuerEmail, from: string, site: string, api = site) {
  const { subject, lines, button, path } = words(item);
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
${lines.filter(Boolean).map((line) => `<p style="margin:0 0 12px;font-size:16px;line-height:1.5">${escapeHtml(line)}</p>`).join("\n")}
<a href="${escapeHtml(link)}" style="display:inline-block;margin-top:12px;background:#111111;color:#ffffff;text-decoration:none;font-size:16px;font-weight:bold;padding:14px 24px;border-radius:8px">${button}</a>
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:#666666">${escapeHtml(why)}</p>
</td></tr></table></body></html>`,
    text: `${subject}\n\n${lines.filter(Boolean).join("\n")}\n\n${button}: ${link}\n\n${why}`,
    ...(office ? { headers: { "List-Unsubscribe": `<${api}/functions/v1/email-stop?id=${item.id}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
    tags: [{ name: "issuer_email", value: item.id }],
  };
}
