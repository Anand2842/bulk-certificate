# What Qertiva records, and what it is called

The handover asks for one name per fact. Qertiva does not run a separate event tool. Each fact is a row the database writes as part of the action, so it cannot disagree with what happened. This page maps the handover's names to those rows. Do not add a second copy of any of them.

Dates and months are counted from midnight to midnight, India time. No event row holds a recipient's name, email, phone or certificate code. Email and message rows do hold the address they were sent to, because they are the delivery record. Support staff see totals on the Support page (`support_scoreboard`).

| Handover name | Where it is |
|---|---|
| `signup_completed`, `email_confirmed` | `auth.users`: `created_at`, `email_confirmed_at`. The first visit's campaign is kept with the sign-up |
| `first_batch_issued`, `batch_issued` | `certificate_batches`: `total_count`, `template_id`, `status`, `finished_at` |
| `free_limit_reached` | `free_allowances`: `used` against `yearly_limit` plus `extra` |
| `abuse_flag_raised` | `free_allowances`: `status` (`review`, `held`) and `review_reason` |
| `payment_started` | `certificate_credit_orders`: `created_at` with no `paid_at` |
| `payment_succeeded`, `offer_price_applied` | `certificate_credit_orders`: `paid_at`, `quantity`, `amount_paise`, `coupon_code` |
| `payment_failed` | `payment_events` and `certificate_credit_orders.last_problem` |
| `credits_granted` | `certificate_credit_entries`, reason `purchase`. Rows are only ever added |
| `refund_completed` | `certificate_credit_refunds`: `status` `processed`, `finished_at` |
| `upgrade_completed` | The first paid order of 500 or more, or a plan set by support in `support_actions` |
| `delivery_sent`, `delivered`, `bounced` | `certificate_emails.status` and `certificate_whatsapp.status` |
| `whatsapp_opt_out` | `whatsapp_opt_outs` |
| `whatsapp_bought`, `whatsapp_charged` | `whatsapp_orders.paid_at`, `whatsapp_charges` (a returned charge has `returned_at`) |
| `sender_stopped` | `email_senders.stopped_at` |
| `verification_viewed` | `certificate_verifications`, `event_type` `verification`, with `outcome`. One opened result counts once. Pressing Verify again, typing the number of the certificate just scanned, or the page updating itself adds nothing. Opening the page again is a new check |
| `code_lookup` that found nothing, `verification_rate_limited` | `code_lookup_misses`, typed codes only: `misses` found nothing, `held` were turned away after 60 misses in ten minutes. One row for each network and minute, kept for 30 days. The network is stored as a one-way code, not an address |
| `recipient_portal_viewed` | `certificate_verifications`, `certificate_view` |
| `share_completed` | `certificate_verifications`, `linkedin` and `share` |
| Recipient downloads | `certificate_verifications`, `certificate_download` |
| `enquiry_clicked` | `certificate_verifications`, `issuer_cta_click` |
| `certificate_corrected`, `_revoked`, `_reissued`, expired | `certificate_lifecycle_events`: `action`, `actor_id`, `reason`, before and after |
| Recipient reports wrong details | `certificate_reports` |
| Any support action | `support_actions`: who, what, why, when |
| `delivery_opened` | `certificate_emails.opened_at`, when the email service reports it. `get_batch_email_report()` also counts a `certificate_view` after the email left |
| `funnel_impression`, `funnel_click` | `scan_offer_events`, `shown` and `pressed`, with the offer and wording. Our own line has no `offer_id` |
| `lead_submitted` | `scan_leads`, with the consent text and time. Name and number are removed after 24 months |
| `lead_status_changed` | `scan_lead_changes` |
| `qertiva_funnel_signup_attributed` | `auth.users`: `utm_source` `certificate`, and the certificate's internal id in `utm_campaign` |
| `analytics_viewed`, `analytics_exported`, `comparison_viewed`, `benchmark_viewed`, `export_started`, `export_completed` | `report_events` |
| `monthly_report_sent` | `issuer_emails` |

## Not recorded yet

These need a website analytics tool, which has not been chosen, and a consent decision for cookies.

- `cta_click`, `signup_started`, `page_not_found`
- `free_meter_prompt_shown`
- Time taken to show a verification result
- `support_ticket_*`, `incident_*`, `backup_completed`, `restore_drill_completed`. These are kept by hand
