# Qertiva: certificates that prove themselves

![Qertiva](https://img.shields.io/badge/Qertiva-v1.0-E4002B)

**Qertiva** covers everything around the certificate: templates, bulk QR generation and traceability. Design. Generate. Verify.

## ✨ Features

- **🏢 Multi-Organization Support** — Create and manage multiple organizations with role-based access (owner, admin, member)
- **🎨 Template Builder** — Drag-and-drop certificate designer with custom backgrounds, logos, signatures, seals, and dynamic text fields
- **📄 Bulk Certificate Generation** — Upload a CSV, map fields, issue up to 10,000 certificates at once, and make the PDFs on your own device
- **🔍 QR Verification** — Every certificate gets a unique QR code linking to a public verification page — no login required
- **🏷️ Your Branding** — Verification pages show the issuer's name. From the Growth plan upwards, Qertiva's name comes off certificates, verification pages and emails
- **📦 Batch Management** — Track generation progress, download batches as ZIP, and manage certificate lifecycle
- **🔐 Authentication** — Email/password signup with email confirmation. Google sign-in is available when configured.
- **📱 Responsive Design** — Fully functional on desktop and mobile devices

## 🛠️ Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, TypeScript, Vite 5 |
| Styling | Tailwind CSS v3, shadcn/ui |
| Backend | Supabase (Auth, Database, Storage, Edge Functions) |
| PDF Generation | pdf-lib |
| QR Codes | qrcode |
| State Management | TanStack React Query |
| Routing | React Router v6 |

## 🚀 Getting Started

### Prerequisites

- Node.js 18+ or Bun
- A Supabase project (or use Lovable Cloud)

### Installation

```bash
# Clone the repository
git clone https://github.com/YOUR_USERNAME/YOUR_REPO.git
cd YOUR_REPO

# Install dependencies
npm install

# Set up environment variables
cp .env.example .env
# Fill in your Supabase URL and anon key

# Start development server
npm run dev
```

### Environment Variables

| Variable | Description |
|----------|-------------|
| `VITE_SUPABASE_URL` | Your Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Your Supabase anon/public key |
| `VITE_GOOGLE_AUTH_ENABLED` | Set to `true` after enabling Google OAuth on the project |

### New Supabase project

Project `bynzdodoqpandvfjfyrr` uses the Mumbai Session pooler on port `5432`. Get the connection string and CA certificate from the project dashboard. Set `PGSSLMODE=verify-full` and `PGSSLROOTCERT` to the downloaded CA path. Keep the password in `PGPASSWORD` for the migration session and out of frontend settings and source control.

Preview pending migrations with the Supabase CLI before applying them.

```bash
supabase db push --db-url="$SUPABASE_DATABASE_URL" --dry-run
supabase db push --db-url="$SUPABASE_DATABASE_URL"
```

Set `SUPABASE_DATABASE_URL` to the Session pooler connection string without the password. The CLI records applied versions so repeat runs only apply pending migrations.

Set the Auth Site URL and add the allowed `/dashboard` and `/reset-password` redirects for the deployed fork. For a public rollout, configure email delivery and verify signup confirmation and password reset with an address outside the Supabase team. For Google sign-in, enable the provider in Supabase, then set `VITE_GOOGLE_AUTH_ENABLED=true` in the frontend.

### Staging

Use a separate Supabase project. Never point staging at `bynzdodoqpandvfjfyrr`. Copy `.env.staging.example` to `.env.staging.local`, set the staging URL and publishable key, and run `npm run staging:check`. Set the Vercel staging project Build Command to `npm run build:staging`; that mode fails if the production project ref is used. `vercel.json` rewrites direct `/verify/:id`, `/print-proof/:token`, `/print-upload/:id/:token`, and dashboard paths to the SPA. Set the staging frontend URL as the Auth Site URL and allow `/dashboard` and `/reset-password` redirects.

### Print Desk

Apply database migrations before deploying the Print Desk frontend. The Print Desk migration adds private proof and press storage and puts legacy certificate PDFs behind workspace access.

Open **Print Desk** in the workspace. Create an event order with landscape PDF, PNG or JPEG artwork, map attendee IDs and names, and share the organizer proof link. The link expires after three days. Release the approved proof to get the press PDF, individual PDFs, and manifest. Reprints use the released page and preserve its verification code. New certificates use workspace credits. Record the offline quote or invoice reference on the order.

Print Desk keeps the artwork, names, and codes. Apply `20261227120000_clear_unneeded_print_files.sql` to clear the rest when a workspace admin opens the job board: replaced artwork and samples, samples whose link has ended, and press PDFs 30 days after the order is closed. Files under a day old and PDF/X-4 exports are never cleared. A cleared sample, press PDF, or reprint is drawn again on the device for no credits. Closed orders over 1,000 pages come back in parts of 1,000.

Confirm trim, bleed, printed names, and QR scans on a paper sample before the full run.

#### Background generation

Apply the Print Desk generation migration and start one worker process. Use **Generate in background** for approved batches of 1,001 to 10,000 pages. The order shows progress when reopened. A worker can reclaim a job after its lease expires. Release uses the current approved proof and charges credits once.

Install Node.js 22 on the worker host. Run `npm ci --include=dev` and `npx playwright install chromium`, then start `npm run print:worker`. Linux hosts can use `npx playwright install --with-deps chromium` to install system dependencies. Set these variables in the worker service environment.

- `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` for the project. Keep the service-role key on the worker.
- `PRINT_VERIFY_ORIGIN` for the public app origin printed into QR codes.
- Optional `PRINT_STORAGE_ORIGIN` for the direct Supabase Storage origin, such as `https://<project-ref>.storage.supabase.co`.
- Optional `PRINT_CHROMIUM_CHANNEL=chrome` to use installed Google Chrome.

Check the project's Storage upload limit for large artwork and press files. The worker uploads the press PDF in resumable chunks. The press PDF and manifest appear together after release. The individual-PDF ZIP is assembled when requested from the order.

#### PDF/X-4 CMYK

Apply the print press exports migration. Install Ghostscript 10.06 or later on the Print Desk worker host and set `PRINT_GHOSTSCRIPT` to the absolute executable path. Restart the worker to enable conversion.

Open **PDF/X-4 CMYK** in a released proof. Upload your printer's CMYK output ICC profile (`.icc` or `.icm`) and create the export. Download the result after preflight. The export uses the approved page order, trim and bleed, serials, and QR codes. It uses zero additional certificate credits. For a CMYK reprint, use the page number from the released manifest to print from the PDF/X-4 file.

### Certificate Issuing

`issue_certificates()` charges the credits, creates the codes, and saves every record in one transaction. The issuer's browser then draws the PDFs from those records (`src/lib/certificate-pdf-source.ts`), so new certificates have no stored PDF and need no worker. Any workspace member can draw them again from the dashboard at no charge. Batches over 500 download in parts. ZIPs leave out revoked and replaced certificates.

A reissue uses one credit and can correct the recipient's name.

The issuer name is saved with each batch. The PDF and the verification page both show that name, so renaming the workspace only affects later certificates.

Redrawing depends on two things staying in place:

- The design saved with each batch in `certificate_batch_designs`, and its uploaded artwork in the `certificate-templates` bucket.
- The bundled artwork in `public/designs/`. Add a new file instead of replacing one that has been used.

Set `VITE_SITE_URL` to the live address. QR codes point there. On Vercel it defaults to the production domain.

#### Retiring the certificate worker

`npm run certificate:worker` is only needed to finish batches queued before `20261227100000_issue_certificates_on_device.sql`. Apply that migration together with the matching frontend. Stop the worker once no `certificate_batches` row is `pending` or `processing`. PDFs it already stored stay in the `certificate-pdfs` bucket and keep downloading from there. Print Desk still uses its own worker.

### Going live with Qertiva

This was done on 28 December 2026. Use the same steps for later releases. Migrations, Edge Functions and the matching frontend go live together.

1. Back up the database.
2. Finish queued work: no `certificate_batches` row should be `pending` or `processing`.
3. Preview with `supabase db push --dry-run`. Every migration up to `20261228140000` was applied to the live database by 28 December 2026, so only newer files should be listed. If an older file is listed, stop and check the migration history first.
4. Deploy the Edge Functions and set their secrets (see Checkout and Emailing certificates).
5. Build the frontend with `VITE_SITE_URL` set to the live address, and have it ready to publish.
6. Apply the migrations, then publish the frontend straight away.
7. Check that the site address and the **Before User Created** hook (`check_new_user`) in Supabase Auth match `supabase/config.toml`. The hook blocks throwaway email addresses. When the domain changes, change the site address too.
8. Add the first support person (see Support).
9. Issue one certificate, scan its QR code on a phone, reissue it, and check that the first one shows as replaced.
10. Check the sender name and wording of the sign-up and password-reset emails in Supabase Auth, and the business name in Razorpay.
11. Stop the certificate worker. Keep the Print Desk worker.

### Checkout

Deploy the `certificate-checkout`, `certificate-refund` and `razorpay-webhook` Supabase Edge Functions. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` as Edge Function secrets. Configure Razorpay automatic capture and send the `payment.captured`, `payment.failed`, `order.paid`, `refund.created`, `refund.processed` and `refund.failed` events to `/functions/v1/razorpay-webhook` on the new project. Verify checkout in Razorpay test mode before switching to live credentials.

If checkout closes before the result appears, **Check payment** on the credits screen can recover recent captured payments. Test order creation, confirmation, webhooks, and recovery locally with `deno test --no-lock --node-modules-dir=none --allow-env supabase/tests/checkout-recovery.test.mjs`.

Support staff refund unused credits from the support screen. `begin_credit_refund()` allows only credits from that payment that are still unused, counting the oldest credits as used first, at the price paid. After 7 days it needs support to confirm that the customer asked in time or that the fault was ours. The credits are taken back first and returned if Razorpay refuses the refund. Each payment has a receipt at `/receipt/:id`. It is not a GST invoice.

Self-serve orders offer Starter (100), Growth (500), and Institute (2,000) packs. Launch prices run from midnight IST on 19 January 2027 to midnight IST on 19 February 2027, in both `src/lib/pricing.ts` and `quote_certificate_credits()`. No GST is charged or shown. Orders of 10,000 or more use the enterprise contact on the pricing page.

Publish approved coupon codes by adding rows to `public.certificate_coupons` with the code, percentage discount, optional end date, `enabled=true` and `is_public=true`. The pricing page shows active public codes. Checkout applies the discount on the server. Coupons never stack: during the launch offer `quote_certificate_credits()` refuses them and the pages hide them.

### Free certificates

Each organisation gets 100 free certificates a year. The year starts with its first certificate. The allowance belongs to the email domain, or to one mailbox on public providers such as Gmail, so a second account at the same domain shares it. Free certificates are used before bought credits, in the same transaction that issues the certificates.

If two accounts use the same issuer name, the newer one can issue 25 until support clears it. Support can also switch on a phone check for free certificates. It is off by default and needs phone sign-in set up in Supabase Auth.

### Validity

A certificate can be verified for as long as Qertiva operates, at no extra charge. `valid_until` is empty unless a certificate has an end date, and nothing sets one yet. The issuer can mark a certificate as expired by hand.

### Policies

The terms, privacy, refund, About and Contact pages are in `src/site/legal.draft.tsx`, which Git ignores because this repository is public. They build to `dist-ssr/drafts`. After legal sign-off, rename the file to `legal-pages.tsx`, import it in `src/site/entry.tsx` and set `VITE_POLICIES_APPROVED=true`.

### Emailing certificates

Emails are off until a sender is ready. To turn them on:

1. Verify a sending domain with Resend and set `RESEND_API_KEY`, `EMAIL_FROM` (such as `certificates@example.com`) and `SITE_URL` as Edge Function secrets.
2. Deploy `certificate-email`, `email-webhook` and `email-stop`. Add a Resend webhook for sent, delivered, delayed, bounced, complained, failed, suppressed, opened and clicked events to `/functions/v1/email-webhook`, and set its signing secret as `RESEND_WEBHOOK_SECRET`.
3. Build the frontend with `VITE_CERTIFICATE_EMAIL_ENABLED=true`.

Each recipient gets a private link to their certificate. An address that bounces permanently, or whose owner marks an email as spam, is not emailed again. The stop link in each email stops the address that email went to, for every certificate from that organisation, for good. Gmail and Yahoo also show their own unsubscribe button, which `email-stop` answers.

Resend's own open and click tracking is off by default and can stay off. Without it, **Opened** and **Clicked** count people who opened their certificate page after the email left.

Sending now works on every plan. Sending at a chosen time, reminders, one email to the office for each batch, and the institute's own sending address need Growth, and the `email_automations` and `email_senders` switches on the Support page. An own address must be a subdomain. It is used only while its DNS records are verified; otherwise emails go from `EMAIL_FROM`. `docs/sender-replies.md` has replies for support.

**Outreach is separate.** Emails to people who are not customers go through another service, never through Resend. That service asks `outreach` who it may write to today, and reports stops and spam to it. Set `OUTREACH_SECRET` and `OUTREACH_FROM`. The function refuses if `OUTREACH_FROM` and `EMAIL_FROM` are on the same domain or one is inside the other: use two subdomains, such as `mail.` and `hello.`. Outreach starts paused, and one spam report pauses it again. Certificate emails never read any of this.

```
POST /functions/v1/outreach   Authorization: Bearer OUTREACH_SECRET
{"action":"clear","emails":["a@example.com"]}   →  {"paused":null,"send":[...],"skip":[{"email":"...","why":"..."}]}
{"action":"stop","email":"a@example.com","reason":"unsubscribed"}   reason: unsubscribed, complained or bounced
```

WhatsApp delivery is built and switched off. `docs/whatsapp-delivery.md` lists what it needs. Test it locally with `DENO_NO_PACKAGE_JSON=1 deno test --no-lock --node-modules-dir=none --allow-env supabase/tests/whatsapp.test.mjs`.

### Support

`/support` finds organisations, payments and certificates, changes allowances, refunds credits, revokes and reissues certificates, and shows the sign-up to payment numbers. Every change needs a reason and is recorded. Staff never sign in as a customer. `docs/support-guide.md` covers the ten most likely requests. Add someone with SQL:

```sql
INSERT INTO public.support_staff (user_id, role) SELECT id, 'admin' FROM auth.users WHERE email = 'person@example.com';
```

### Design library

`src/lib/sector-designs.json` describes the 30 sector designs. `node scripts/render-sector-designs.mjs` draws artwork that is missing, using Google Chrome. Give a changed design a new id, because issued certificates keep using the old file.

### Database and function tests

`supabase/tests/database/run.sh` runs the migrations and SQL tests on a local Postgres. `deno test --no-lock --node-modules-dir=none --allow-env --allow-read supabase/tests/*.test.mjs` tests the Edge Functions.

`BLOCKERS.md` lists every outside service with the setting that turns the real one on. `MAIL_MODE=test`, `RAZORPAY_MODE=mock`, `WHATSAPP_MODE=test` and `WEBHOOK_MODE=test` use stand-ins that send and charge nothing. New features are off until they are switched on in the support screen. `docs/api.md` is the customer guide to webhooks and the API.

## 📁 Project Structure

```
src/
├── components/
│   ├── dashboard/       # Dashboard-specific components (CSV upload, etc.)
│   ├── landing/         # Landing page sections (Hero, Features, FAQ, etc.)
│   └── ui/              # shadcn/ui component library
├── contexts/            # Auth context provider
├── hooks/               # Custom hooks (certificate generation, toast, etc.)
├── integrations/        # Supabase client & type definitions
├── lib/                 # Utilities (certificate PDF generator, helpers)
├── pages/               # Route pages (Dashboard, Login, Verify, etc.)
└── main.tsx             # App entry point
```

## 🔄 How It Works

1. **Sign Up** → Create an account and confirm your email
2. **Create Organization** → Set up your org with name and optional logo
3. **Design Template** → Build a certificate template with the drag-and-drop builder
4. **Add Recipients** → Enter one recipient or import a CSV or Excel file. Excel dates and IDs keep the format shown in the sheet.
5. **Generate Certificates** → Bulk-generate branded PDF certificates with unique QR codes
6. **Share & Verify** → Anyone scans the QR code to compare the certificate with the issuer's record on a public page

## 🔐 Security

- Row-Level Security (RLS) on all database tables
- Organization-scoped data isolation
- Security-definer functions for cross-table access checks
- Anonymous verification without exposing private data

## Copyright

© 2026 Meetpass. All rights reserved.

## 🤝 Contributing

Contributions are welcome! Please open an issue or submit a pull request.

---

Built with ❤️ using [Lovable](https://lovable.dev)

## Public pages

`npm run build` runs `vite build`, then `scripts/build-site.mjs`. The script writes the pages in `src/site` (certificate templates, help centre, the `/free-certificates` advert page) as plain HTML, adds a readable copy of the home page to `index.html`, and writes `sitemap.xml`. Addresses without a file of their own open `app.html`. `npm run dev` does not serve these pages, so check them in a build.

Addresses in the sitemap come from `VITE_SITE_URL`, or from the production domain on Vercel. `public/samples` holds pictures of finished certificates. After changing a design, run `node scripts/render-sample-certificates.mjs`.

A page named `*.draft.tsx` is ignored by Git and is written to `dist-ssr/drafts` only.

A visitor's first `utm_*` values are saved with their account at sign-up, in `raw_user_meta_data`.
