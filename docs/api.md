# Webhooks and API

For issuers on the Growth plan and above. Set both up under **Connections** in the dashboard. The base address is shown there.

## API

Read only. Send the key as a Bearer token. Each key can make 60 calls a minute.

```sh
curl -H "Authorization: Bearer qk_…" "https://<address>/functions/v1/api/leads?after=2027-01-20T00:00:00Z"
```

| Address | Returns | Plan |
| --- | --- | --- |
| `/stats` | The numbers on the Reports page. No names | Growth |
| `/leads` | Enquiries, oldest first, about 200 at a time. `total` is how many you have in all. `version` is `a` or `b`, the version of the offer the person answered | Growth |
| `/certificates` | Certificates with their status, end date and number of checks, oldest first, about 500 at a time | Institute |

For the next page, send `after` with the last `created_at` (enquiries) or `issued_at` (certificates) that you received. An empty list means you have everything. Certificates from one batch share a time and are never split, so a page can hold more than 500. The same goes for enquiries that came at the same moment.

To check your CRM against us, count the enquiry `id`s you hold and compare with `total`. If you have fewer, read again from the start and keep each `id` once. `/leads` does not send an enquiry again when its status changes: use the `lead.updated` webhook for that. The file from the Enquiries page has the same ids.

Errors are `{ "error": "…" }` with status 400, 401 (key), 403 (plan), 404 or 429 (wait a minute).

Phone numbers are digits only, with the country code: `919876543210`. Names and numbers are removed after 24 months.

## Webhooks

We send a POST with JSON when something happens:

```json
{ "id": "…", "event": "lead.created", "created_at": "…", "data": { "id": "…", "name": "Asha Rao", "phone": "919876543210", "status": "new", "doubtful": false, "consent": "…", "offer": "…", "course": "…", "created_at": "…" } }
```

| Event | When | `data` |
| --- | --- | --- |
| `lead.created` | Someone sends an enquiry | As above |
| `lead.updated` | You change its status | As above |
| `certificate.expiring` | A certificate is about to end | `code`, `valid_until`, `days` left |
| `certificate.expired` | A certificate has ended | `code`, `valid_until`, `days` (0) |
| `certificate.extended` | Its end date moves | `code`, `valid_until` |

Answer with a 2xx status within 10 seconds. Otherwise we try again after about 1, 5, 25 minutes, 2 hours and 10 hours. The `id` stays the same, so ignore one you have already handled. After 10 failures in a row the webhook stops, and you can start it again under Connections.

### Check that it came from us

`Qertiva-Signature` holds `t=<seconds>,v1=<signature>`. The signature is an HMAC-SHA256 of `<t>.<body>`, made with the secret shown when you added the webhook.

```js
import { createHmac, timingSafeEqual } from "node:crypto";

function isGenuine(header, rawBody, secret) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((part) => part.split("=")));
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  return Math.abs(Date.now() / 1000 - t) < 300 && v1?.length === expected.length && timingSafeEqual(Buffer.from(v1), Buffer.from(expected));
}
```
