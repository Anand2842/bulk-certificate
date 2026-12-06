import { createClient } from "npm:@supabase/supabase-js@2.102.1";

export const database = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const encoder = new TextEncoder();

export async function validSignature(secret: string, message: string, signature: unknown) {
  if (typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const signatureBytes = Uint8Array.from(signature.match(/../g)!, (byte) => Number.parseInt(byte, 16));
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"],
  );
  return crypto.subtle.verify("HMAC", key, signatureBytes, encoder.encode(message));
}

export interface RazorpayPayment {
  id: string;
  order_id: string;
  status: string;
  amount: number;
  currency: string;
}

export async function settlePayment(payment: RazorpayPayment) {
  if (payment.status !== "captured" || payment.currency !== "INR") return null;
  const { data, error } = await database.rpc("settle_certificate_credit_order", {
    _provider_order_id: payment.order_id,
    _provider_payment_id: payment.id,
    _amount_paise: payment.amount,
  });
  if (error) throw error;
  return data as number;
}
