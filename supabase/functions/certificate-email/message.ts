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
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const oneLine = (value: string) => value.replace(/[\p{Cc}\s]+/gu, " ").trim();

/** One recipient's email. `from` is the bare sending address; the issuer's name goes in front of it. */
export function certificateMessage(item: QueuedEmail, from: string, site: string) {
  const issuer = oneLine(item.org_name).slice(0, 80);
  const link = `${site}/c/${item.recipient_token}`;
  const color = /^#[0-9a-f]{6}$/i.test(item.color ?? "") ? item.color! : "#111111";
  // White text needs a dark enough button.
  const [red, green, blue] = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  const button = 0.299 * red + 0.587 * green + 0.114 * blue > 150 ? "#111111" : color;
  const logo = /^https:\/\//.test(item.org_logo_url ?? "")
    ? `<img src="${escapeHtml(item.org_logo_url!)}" alt="${escapeHtml(issuer)}" height="48" style="display:block;max-width:200px;height:48px;width:auto;margin:0 0 24px">` : "";
  const name = escapeHtml(oneLine(item.recipient_name));
  const news = item.corrected
    ? `${issuer} has corrected the name on your certificate. The code and QR code are the same. Open it to download the new PDF`
    : `${issuer} has issued you a certificate. Open it to download the PDF or share it`;

  const branded = item.show_qertiva !== false;
  const sentBy = branded ? `Sent by Qertiva for ${issuer}.` : `Sent for ${issuer}.`;

  return {
    from: `"${issuer.replace(/["\\<>]/g, "")}${branded ? " via Qertiva" : ""}" <${from}>`,
    to: [item.email],
    ...(item.reply_to ? { reply_to: item.reply_to } : {}),
    subject: item.corrected ? `Your corrected certificate from ${issuer}` : `Your certificate from ${issuer}`,
    html: `<!doctype html><html lang="en"><body style="margin:0;background:#f4f4f2;font-family:Arial,Helvetica,sans-serif;color:#1c1c1c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px"><tr><td style="padding:32px">
${logo}<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">${item.corrected ? "Your certificate has been corrected" : "Your certificate is ready"}</h1>
<p style="margin:0 0 24px;font-size:16px;line-height:1.5">Hello ${name}, ${escapeHtml(news)}.</p>
<a href="${link}" style="display:inline-block;background:${button};color:#ffffff;text-decoration:none;font-size:16px;font-weight:bold;padding:14px 24px;border-radius:8px">Open certificate</a>
<p style="margin:24px 0 0;font-size:14px;line-height:1.5;color:#555555">Certificate code ${escapeHtml(item.code)}. Anyone can use it to verify the certificate.</p>
<p style="margin:8px 0 0;font-size:14px;line-height:1.5;color:#555555">This link is private to you. To let someone check the certificate, share its verification page.</p>
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:#666666">${escapeHtml(sentBy)} If this was not meant for you, ignore this email.</p>
</td></tr></table></body></html>`,
    text: `Hello ${oneLine(item.recipient_name)},\n\n${news}:\n${link}\n\nCertificate code ${item.code}. Anyone can use it to verify the certificate.\nThis link is private to you.\n\n${sentBy} If this was not meant for you, ignore this email.`,
    tags: [{ name: "certificate_email", value: item.id }],
  };
}
