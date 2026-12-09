# CertifyPro – Certificate Generation & Verification Platform

![CertifyPro](https://img.shields.io/badge/CertifyPro-v1.0-blue) ![License](https://img.shields.io/badge/license-MIT-green)

**CertifyPro** is a full-stack SaaS platform for organizations to create, issue, and verify digital certificates at scale — with QR-code verification, white-labeled branding, and bulk generation.

## ✨ Features

- **🏢 Multi-Organization Support** — Create and manage multiple organizations with role-based access (owner, admin, member)
- **🎨 Template Builder** — Drag-and-drop certificate designer with custom backgrounds, logos, signatures, seals, and dynamic text fields
- **📄 Bulk Certificate Generation** — Upload a CSV, map fields, and generate up to 10,000 PDF certificates in the background, even after closing the tab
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
supabase db push --remote="$SUPABASE_DATABASE_URL" --dry-run --skip-vault
supabase db push --remote="$SUPABASE_DATABASE_URL" --skip-vault
```

Set `SUPABASE_DATABASE_URL` to the Session pooler connection string without the password. The CLI records applied versions so repeat runs only apply pending migrations.

Set the Auth Site URL and add the allowed `/dashboard` and `/reset-password` redirects for the deployed fork. For a public rollout, configure email delivery and verify signup confirmation and password reset with an address outside the Supabase team. For Google sign-in, enable the provider in Supabase, then set `VITE_GOOGLE_AUTH_ENABLED=true` in the frontend.

### Staging

Use a separate Supabase project. Never point staging at `bynzdodoqpandvfjfyrr`. Copy `.env.staging.example` to `.env.staging.local`, set the staging URL and publishable key, and run `npm run staging:check`. Set the Vercel staging project Build Command to `npm run build:staging`; that mode fails if the production project ref is used. `vercel.json` rewrites direct `/verify/:id`, `/print-proof/:token`, `/print-upload/:id/:token`, and dashboard paths to the SPA. Set the staging frontend URL as the Auth Site URL and allow `/dashboard` and `/reset-password` redirects.

### Print Desk

Apply database migrations before deploying the Print Desk frontend. The Print Desk migration adds private proof and press storage and puts legacy certificate PDFs behind workspace access.

Open **Print Desk** in the workspace. Create an event order with landscape PDF or PNG artwork, map attendee IDs and names, and share the organizer proof link. The link expires after three days. Release the approved proof to get the press PDF, individual PDFs, and manifest. Reprints use the released page and preserve its verification code. New certificates use workspace credits. Record the offline quote or invoice reference on the order.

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

### Certificate Background Generation

In staging, apply all migrations through `20261208120000_verification_funnel_analytics.sql` in order before deploying the frontend or worker. Bulk issuance queues a batch and returns control immediately. The worker renders drafts, uploads PDFs, and activates each certificate. The Batches dashboard refreshes while a visible batch is active. Issued PDFs remain available from the dashboard and ZIP download.

Install Node.js 22 on the worker host. Run `npm ci --include=dev --legacy-peer-deps` and `npx playwright install chromium`. Start `npm run certificate:worker` in addition to `npm run print:worker` or as a separate service. Set these variables in the worker service environment.

- `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` for the project. Keep the service-role key on the worker.
- `CERTIFICATE_VERIFY_ORIGIN` for the public app origin encoded in certificate QR codes. This falls back to `PRINT_VERIFY_ORIGIN` when both run in one environment.
- Optional `CERTIFICATE_CHROMIUM_CHANNEL=chrome` to use installed Google Chrome. This falls back to `PRINT_CHROMIUM_CHANNEL`.

For a private Railway worker service, run `node scripts/prepare-certificate-worker.mjs` from the repository root. Deploy the printed directory as the source root. Its Dockerfile installs Node 22 and Chromium, then starts `npm run certificate:worker`. Set the three staging environment variables in Railway and set `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=30` so the worker can record an interrupted lease on shutdown. The service needs no public domain. `CERTIFICATE_VERIFY_ORIGIN` points to the staging frontend.

Bundled design artwork is served by the worker, and uploaded template artwork is read from Supabase Storage. Public HTTPS logo URLs are also supported.

A worker can reclaim a batch after its lease expires. The current lease authorizes PDF publication. The queue stops retrying after three interrupted attempts. Credits are charged only when a draft becomes active, so failed drafts are not billed.

Worker logs emit `certificate_queue_health` every minute. A warning means the oldest waiting batch is at least five minutes old or a batch reports repeated failures, a storage error, or credit exhaustion. Counts include active batches and batches finished within the last hour. Alert on a warning, `certificate_queue_health_unavailable`, or three missed samples. A healthy idle worker still emits samples.

Before promoting to production, run staging batches of 1, 25, and 1,000 certificates with Latin and Devanagari names. Cover bundled and uploaded artwork. Close the generation tab, then reopen Batches to check progress, download the ZIP, and verify a QR code. Compare the balance before queueing and after issuance. Interrupt a staging worker mid-batch and confirm that lease recovery resumes without duplicate PDFs or debits. Check the dashboard and worker logs for a failed batch, a storage error, and exhausted credits.

### Checkout

Deploy the `certificate-checkout` and `razorpay-webhook` Supabase Edge Functions. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` as Edge Function secrets. Configure Razorpay automatic capture and send the `payment.captured` event to `/functions/v1/razorpay-webhook` on the new project. Verify checkout in Razorpay test mode before switching to live credentials.

If checkout closes before the result appears, **Check payment** on the credits screen can recover recent captured payments. Test order creation, confirmation, webhooks, and recovery locally with `deno test --no-lock --node-modules-dir=none --allow-env supabase/tests/checkout-recovery.test.mjs`.

New accounts receive 50 free certificates. Self-serve orders offer packs of 100, 500, and 1,000, plus any whole quantity from 1,001 to 5,000. Larger single orders use the enterprise contact on the pricing page.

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
