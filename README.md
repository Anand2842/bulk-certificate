# CertifyPro – Certificate Generation & Verification Platform

![CertifyPro](https://img.shields.io/badge/CertifyPro-v1.0-blue) ![License](https://img.shields.io/badge/license-MIT-green)

**CertifyPro** is a full-stack SaaS platform for organizations to create, issue, and verify digital certificates at scale — with QR-code verification, white-labeled branding, and bulk generation.

## ✨ Features

- **🏢 Multi-Organization Support** — Create and manage multiple organizations with role-based access (owner, admin, member)
- **🎨 Template Builder** — Drag-and-drop certificate designer with custom backgrounds, logos, signatures, seals, and dynamic text fields
- **📄 Bulk Certificate Generation** — Upload a CSV, map fields, and generate hundreds of PDF certificates in one click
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
