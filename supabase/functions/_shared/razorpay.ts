import { createClient } from "npm:@supabase/supabase-js@2.102.1";

export const database = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const encoder = new TextEncoder();

type RazorpayRequest = (path: string, options?: { body: string; method: "POST"; headers?: Record<string, string>; timeout?: number }) => Promise<Response>;

const mockKeys = { keyId: "rzp_mock", keySecret: "mock-secret" };
const mockId = (kind: string) => `${kind}_mock${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;

/** Takes no money. Orders, payments and refunds are kept in the test_payments table and look like Razorpay's. */
const mockRequest: RazorpayRequest = async (path, options) => {
  const table = database.from("test_payments");
  const input = options ? JSON.parse(options.body) : null;
  const [area, id, action] = path.split("/").map(decodeURIComponent);
  const save = async (kind: string, entity: { id: string }, parent: string | null = null) => {
    const { error } = await table.insert({ id: entity.id, kind, parent_id: parent, entity });
    if (error) throw error;
    return Response.json(entity);
  };
  if (area === "orders" && !id && input) {
    return save("order", { id: mockId("order"), entity: "order", amount: input.amount, currency: input.currency, receipt: input.receipt, status: "created" } as { id: string });
  }
  if (area === "orders" && action === "payments") {
    const { data, error } = await table.select("entity").eq("kind", "payment").eq("parent_id", id);
    if (error) throw error;
    return Response.json({ items: data.map(({ entity }: { entity: unknown }) => entity) });
  }
  if (area === "payments" && action === "refund" && input) {
    // The same refund asked for twice is one refund.
    const { data } = await table.select("entity").eq("kind", "refund").eq("parent_id", id).eq("entity->>receipt", input.receipt).maybeSingle();
    return data ? Response.json(data.entity)
      : save("refund", { id: mockId("rfnd"), payment_id: id, amount: input.amount, receipt: input.receipt, notes: input.notes, status: "processed" } as { id: string }, id);
  }
  if (area === "payments" && id) {
    const { data, error } = await table.select("entity").eq("id", id).maybeSingle();
    if (error) throw error;
    return data ? Response.json(data.entity) : Response.json({ error: { description: "No such payment" } }, { status: 404 });
  }
  return Response.json({ error: { description: "Not found" } }, { status: 404 });
};

/** Pays a mock order, as someone finishing Razorpay's checkout would. Returns what the checkout hands back. */
export async function payMockOrder(orderId: string, amount: number) {
  const payment = { id: mockId("pay"), order_id: orderId, status: "captured", amount, currency: "INR" };
  const { error } = await database.from("test_payments").insert({ id: payment.id, kind: "payment", parent_id: orderId, entity: payment });
  if (error) throw error;
  const key = await crypto.subtle.importKey("raw", encoder.encode(mockKeys.keySecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`${orderId}|${payment.id}`)));
  return { razorpay_order_id: orderId, razorpay_payment_id: payment.id, razorpay_signature: Array.from(signature, (byte) => byte.toString(16).padStart(2, "0")).join("") };
}

/** RAZORPAY_MODE=mock uses the stand-in, and never beside a live key. Otherwise payments need the two keys, and are off without them. */
export function razorpaySetup() {
  const keyId = Deno.env.get("RAZORPAY_KEY_ID");
  const keySecret = Deno.env.get("RAZORPAY_KEY_SECRET");
  if (Deno.env.get("RAZORPAY_MODE") === "mock" && !keyId?.startsWith("rzp_live")) return { ...mockKeys, request: mockRequest, mock: true };
  if (!keyId || !keySecret) return null;
  const request: RazorpayRequest = (path, options) => fetch(`https://api.razorpay.com/v1/${path}`, {
    method: options?.method, body: options?.body,
    headers: { Authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}`, "Content-Type": "application/json", ...options?.headers },
    signal: AbortSignal.timeout(options?.timeout ?? 10_000),
  });
  return { keyId, keySecret, request, mock: false };
}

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
