# Qertiva: certificates that prove themselves

![Qertiva](https://img.shields.io/badge/Qertiva-v1.0-E4002B) ![License](https://img.shields.io/badge/license-MIT-green)

**Qertiva** covers everything around the certificate: templates, bulk QR generation and traceability. Design. Generate. Verify.

## ✨ Features

- **🏢 Multi-Organization Support** — Create and manage multiple organizations with role-based access (owner, admin, member)
- **🎨 Template Builder** — Drag-and-drop certificate designer with custom backgrounds, logos, signatures, seals, and dynamic text fields
- **📄 Bulk Certificate Generation** — Upload a CSV, map fields, issue up to 10,000 certificates at once, and make the PDFs on your own device
- **🔍 QR Verification** — Every certificate gets a unique QR code linking to a public verification page — no login required
- **🏷️ White-Label Branding** — Verification pages display the issuing organization's name and logo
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

Open **Print Desk** in the workspace. Create an event order with landscape PDF or PNG artwork, map attendee IDs and names, and share the organizer proof link. The link expires after three days. Release the approved proof to get the press PDF, individual PDFs, and manifest. Reprints use the released page and preserve its verification code. New certificates use workspace credits. Record the offline quote or invoice reference on the order.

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

The three `20261227*` migrations and the matching frontend must go live together. Once the migrations are applied, the previous frontend can no longer issue certificates.

1. Back up the database.
2. Finish queued work: no `certificate_batches` row should be `pending` or `processing`.
3. Preview with `supabase db push --dry-run`. Every migration up to `20261227120000` was applied to the live database by 28 December 2026, so only newer files should be listed. If an older file is listed, stop and check the migration history first.
4. Build the frontend with `VITE_SITE_URL` set to the live address, and have it ready to publish.
5. Apply the migrations, then publish the frontend straight away.
6. Issue one certificate, scan its QR code on a phone, reissue it, and check that the first one shows as replaced.
7. Check the sender name and wording of the sign-up and password-reset emails in Supabase Auth, and the business name in Razorpay.
8. Stop the certificate worker. Keep the Print Desk worker.

### Checkout

Deploy the `certificate-checkout` and `razorpay-webhook` Supabase Edge Functions. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` as Edge Function secrets. Configure Razorpay automatic capture and send the `payment.captured` event to `/functions/v1/razorpay-webhook` on the new project. Verify checkout in Razorpay test mode before switching to live credentials.

If checkout closes before the result appears, **Check payment** on the credits screen can recover recent captured payments. Test order creation, confirmation, webhooks, and recovery locally with `deno test --no-lock --node-modules-dir=none --allow-env supabase/tests/checkout-recovery.test.mjs`.

New accounts receive 25 free certificates. Self-serve orders offer Starter (100), Growth (500), and Institute (2,000) packs. Launch prices end at midnight IST on 19 February 2027, in both `src/lib/pricing.ts` and `quote_certificate_credits()`. Prices exclude GST, and checkout does not add it. Orders of 10,000 or more use the enterprise contact on the pricing page.

Publish approved coupon codes by adding rows to `public.certificate_coupons` with the code, percentage discount, optional end date, `enabled=true` and `is_public=true`. The pricing page shows active public codes. Checkout applies the discount on the server.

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
6. **Share & Verify** → Recipients scan the QR code to verify authenticity on a public page

## 🔐 Security

- Row-Level Security (RLS) on all database tables
- Organization-scoped data isolation
- Security-definer functions for cross-table access checks
- Anonymous verification without exposing private data

## 📜 License

This project is licensed under the MIT License.

## 🤝 Contributing

Contributions are welcome! Please open an issue or submit a pull request.

---

Built with ❤️ using [Lovable](https://lovable.dev)
