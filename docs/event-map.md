# What Qertiva records, and what it is called

This is the only place events are defined. Change it in the same commit as the code.

Qertiva does not run a separate event tool. Each fact is a row the database writes as part of the action, so it cannot disagree with what happened. Do not add a second copy of any of them.

## Certificate events

`analytics_events` lists every certificate event under one name. It is a view of the rows named below, not a copy. Each event has a name, a category, the organisation, the certificate (or the Print Desk certificate) and the time. Nothing else.

| Event | Category | Recorded when | Not counted | Row it comes from |
|---|---|---|---|---|
| `issued` | `digital`, `print` | A certificate is issued, or a Print Desk certificate is made. Revoking or replacing it later does not take this away. A replacement is a new certificate, so it counts too | Drafts | `certificates.issued_at`, `print_issuances.issued_at` |
| `delivered` | `email`, `whatsapp` | The email or WhatsApp service says the message with the certificate arrived. A message that was opened, or reported as spam, had arrived. Once for each message | "Sent" is not delivered. Reminders and other notes | `certificate_message_events` |
| `bounced` | `email` | The email service says it could not be delivered. Once for each message. It can follow `delivered`, so a message has arrived for good when it has `delivered` and no `bounced` | Addresses we did not write to | `certificate_message_events` |
| `message_opened` | `email`, `whatsapp` | The service reports that the message was opened or read. Once for each message. Some mail apps open messages by themselves and some hide it, so treat it as a guide | | `certificate_message_events` |
| `opened` | | The recipient's private page is opened. Every opening counts | The public verification page. A certificate that is not active | `certificate_verifications`, `certificate_view` |
| `downloaded` | | The recipient saves the PDF from that page | Files the issuer downloads | `certificate_verifications`, `certificate_download` |
| `shared` | `whatsapp`, `linkedin_post`, `linkedin_profile`, `instagram_story`, `instagram_post`, `facebook`, `x`, `telegram`, `other` | The recipient presses a share button. We cannot see whether they then post it, so say "shares started" or "shares", never "posts". `other` also covers shares from before the platform was recorded | | `certificate_verifications`, `share` and `linkedin` |
| `scanned` | `qr_or_link`, `typed`, `not_known` | The public verification page shows a certificate, whatever its status. One opened result counts once. Pressing Verify again, typing the number of the certificate just scanned, or the page updating itself adds nothing. Opening the page again is a new scan. `not_known` is from before 31 December | Codes that find nothing. They belong to no organisation | `certificate_verifications`, `verification` |
| `issuer_link_clicked` | | Someone presses the issuer's own button on the verification page | | `certificate_verifications`, `issuer_cta_click` |
| `funnel_impression` | `issuer`, `qertiva` | An offer, or Qertiva's own line, is shown under a result. Since 1 January 2027 that is when the visitor scrolls to it, not when the page opens | Offers that are switched off, or that nobody scrolled to. The renewal card, which is not an offer | `scan_offer_events`, `shown` |
| `funnel_click` | `issuer`, `qertiva` | It is pressed | Hiding it | `scan_offer_events`, `pressed` |
| `funnel_lead` | `issuer`, `renewal` | Someone sends their name and number, with consent, about an offer or to renew a certificate | The same number for the same offer within a day | `scan_leads` |

### Rules

- **Only ever added.** The database refuses to change or delete an event, even for Qertiva's own server. There are three exceptions. After 13 months the city, state and visitor code of a scan are cleared. After 24 months the name, number and visitor code of an enquiry are removed. Support can clear a test organisation. The event itself stays in the first two. An enquiry's status can change, and each change is a row in `scan_lead_changes`. Every version of an offer, who saved or removed it and why, is a row in `scan_offer_history`, which stays even when the offer is deleted.
- **IDs and categories only.** The list has no name, email, phone, certificate code, place or device. The rows behind it hold the kind of device, and the city and state once that is switched on, for the issuer's own reports. They never hold an IP address or what the browser calls itself. An enquiry's name and number are in `scan_leads`, for the issuer who received it.
- **One organisation at a time.** An event is filed under the organisation that issued the certificate. Members see their own numbers through the report functions, which check membership and plan. No sign-in, and not even the server key, can read `analytics_events` or write an event directly.
- **Test organisations are left out** of `analytics_events`, so they are left out of every total built on it. Any number that covers more than one organisation must come from it. A test organisation still sees its own numbers on its own pages.
- **Money is different.** Payments, revenue, refunds and checkouts on the Support page include everyone, so that they match the payment provider.
- **At most 60 a minute for one certificate**, for everything on its pages together and for offers together, so that nobody can run a number up by pressing a button.
- Delivery events from before 1 January 2027 carry the last time known for the message.

## Which report uses what

Every number is counted from the rows above when the page opens. Nothing is stored.

| Report | Function | Who | How it counts |
|---|---|---|---|
| First page, three totals | `get_certificate_counts` | Everyone | All `issued`, `scanned` and `shared` |
| Report page | `get_certificate_journey` | Free and Starter get three totals. Growth and above get everything | The path counts each certificate once at each step. `delivered` leaves out a message that later bounced. Enquiries and admissions count people |
| Comparison, people who share | `compare_certificates`, `get_top_sharers` | Growth and above. Branches: Institute and above | The same rows and the same choices as the report page, so the parts add up to it |
| Months after 30 days | `get_cohorts` | Growth and above, with the `comparisons` switch | What happened in the 30 days after each online certificate was issued. A month with fewer than 20 certificates, or whose 30 days are not over, gets no result |
| Issuers of your size | `get_benchmark` | The same | The middle issuer of at least `benchmark_min_organizations` real ones. No result below that, or while it is not set |
| Monthly email | `report_facts` | Growth and above, unless turned off | The path of certificates issued in the month. Scans, shares, enquiries and admissions that happened in the month |
| Alerts | `run_alerts` | Growth and above, with the `alerts` switch | A rise: at least 50 scans in a day and five times the usual. A fall: a week at a fifth or less of the quietest of the four weeks before, when each of those had at least 50 |

## Everything else

Dates and months are counted from midnight to midnight, India time. Email and message rows hold the address they were sent to, because they are the delivery record. Support staff see totals on the Support page (`support_scoreboard`).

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
| `delivery_sent`, and where a message is now | `certificate_emails.status` and `certificate_whatsapp.status`. This changes as the message moves on, so count arrivals from `delivered` above |
| `whatsapp_opt_out` | `whatsapp_opt_outs` |
| `whatsapp_bought`, `whatsapp_charged` | `whatsapp_orders.paid_at`, `whatsapp_charges` (a returned charge has `returned_at`) |
| `sender_stopped` | `email_senders.stopped_at` |
| `code_lookup` that found nothing, `verification_rate_limited` | `code_lookup_misses`, typed codes only: `misses` found nothing, `held` were turned away after 60 misses in ten minutes. One row for each network and minute, kept for 30 days. The network is stored as a one-way code, not an address |
| `certificate_corrected`, `_revoked`, `_reissued`, expired | `certificate_lifecycle_events`: `action`, `actor_id`, `reason`, before and after |
| Recipient reports wrong details | `certificate_reports` |
| Any support action | `support_actions`: who, what, why, when |
| The handover's `verification_viewed`, `recipient_portal_viewed`, `share_completed`, `enquiry_clicked`, `delivery_opened`, `lead_submitted` | `scanned`, `opened`, `shared`, `issuer_link_clicked`, `message_opened`, `funnel_lead` above. `get_batch_email_report()` also counts an `opened` after the email left as an opened email |
| `lead_status_changed` | `scan_lead_changes` |
| `qertiva_funnel_signup_attributed` | `auth.users`: `utm_source` `certificate`, and the certificate's internal id in `utm_campaign`. The first visit's campaign is kept, so someone an advert brought first stays with the advert. The issuer gets only a total (`get_introductions`), and none below three people |
| `analytics_viewed`, `analytics_exported`, `comparison_viewed`, `benchmark_viewed`, `export_started`, `export_completed` | `report_events` |
| `monthly_report_sent`, `monthly_report_opened` | `issuer_emails`, kind `monthly_report`: `sent_at`, `opened_at`. Opened means that the owner pressed the button in the email, or that the email service reported it. Kept once. Totals on the Support page (`support_report_emails`) |
| Alerts sent | `issuer_emails`, kinds `scan_spike`, `scan_drop`, `delivery_problem` |

## Not recorded yet

These need a website analytics tool, which has not been chosen, and a consent decision for cookies.

- `cta_click`, `signup_started`, `page_not_found`
- `free_meter_prompt_shown`
- Time taken to show a verification result
- `support_ticket_*`, `incident_*`, `backup_completed`, `restore_drill_completed`. These are kept by hand
