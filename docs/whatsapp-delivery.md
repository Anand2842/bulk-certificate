# WhatsApp delivery

**Status:** built and tested against a stand-in on 28 December 2026. Payment, the switch and the fuller tests were added on 1 January 2027. Switched off. Nothing has been sent through the real WhatsApp yet.

**Decision:** Qertiva launches on 19 January 2027 without it unless Meta has approved everything below by then. The fallback date is **31 March 2027**, proposed and not yet confirmed by the owner. The owner will supply the WhatsApp account.

**Until it is live:** no page, email or advert says that Qertiva sends on WhatsApp. An issuer can still paste a certificate link into WhatsApp themselves.

## What it does

1. Sends only the approved template: the recipient's name, the issuer, the certificate code and the private link.
2. Sends only after the issuer confirms that the recipients agreed. It keeps who confirmed that, and when.
3. Never messages a number again after a STOP, UNSUBSCRIBE or बंद reply, or after the person blocks the sender. This covers every issuer on Qertiva.
4. Shows sent, delivered, read or not sent for each recipient.
5. Charges ₹0.30 for a message when it is queued, once. A message that is not sent is given back. So is one that WhatsApp has not confirmed after two days; if news of it comes later, it counts again. A batch that costs more than the balance is not sent at all.
6. Never repeats a message by itself. If WhatsApp does not answer, the message shows as "Not confirmed" and a person decides.

A number without a country code is taken as an Indian mobile.

## What the owner needs to supply

- A Meta business account that has passed verification
- A phone number used only for this
- A payment method in Meta. Meta charges for template messages, and Qertiva pays. Issuers pay Qertiva ₹0.30 a message, in advance. It is an add-on for paid packs and is never included free.

Settle the final web address first. It is part of the approved template, so changing it later means a new approval.

## Turning it on

1. In Meta, create a template named `certificate_ready`, category Utility, language English (`en`):
   - Body: `Hello {{1}}, {{2}} has issued you a certificate. Its code is {{3}}. Open it to download or share it. Reply STOP to get no more messages.`
   - Button: visit website, dynamic, `https://YOUR-ADDRESS/c/{{1}}`
2. Set the Edge Function secrets `WHATSAPP_ACCESS_TOKEN` (a permanent system-user token), `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE` (`certificate_ready`), `WHATSAPP_APP_SECRET` and `WHATSAPP_VERIFY_TOKEN` (any long random text).
3. The database update `20261228140000_certificate_whatsapp.sql` is already live (28 December 2026). The update `20270101190000_whatsapp_paid.sql` adds the price and the switch. Deploy `certificate-whatsapp`, `whatsapp-webhook`, `offer-checkout`, `razorpay-webhook` and `scheduled-work`.
4. In Meta, add the webhook `/functions/v1/whatsapp-webhook` with the same verify token and subscribe it to `messages`.
5. Send one certificate to your own phone with the function before showing it to anyone. Check that Delivered and Read appear, then reply STOP and check that a second send is refused. If Meta rejects `biz_opaque_callback_data`, check its place in the request: Meta's guide does not show it.
6. On the Support page, turn on **WhatsApp delivery**. It is off until then, and turning it off stops messages that still wait.

To try it without Meta, set `WHATSAPP_MODE=test`: messages go to the **Test messages** list on the Support page.

New Meta accounts can message about 250 people a day. The rest wait, or show as not sent with Meta's reason, and can be sent again.

**Go or no-go check:** 1 March 2027. If Meta has not approved the account and the template by then, set a new date here.
