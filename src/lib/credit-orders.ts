import { supabase } from "@/integrations/supabase/client";

export interface CreditOrder {
  id: string;
  receipt_number: number | null;
  quantity: number;
  amount_paise: number;
  coupon_code: string | null;
  created_at: string;
  paid_at: string | null;
  payment_id: string | null;
  problem: string | null;
  refunds: { id: string; quantity: number; amount_paise: number; status: "pending" | "processed" | "failed"; created_at: string }[];
}

export const receiptNumber = ({ receipt_number }: CreditOrder) => `QRT-R-${String(receipt_number).padStart(5, "0")}`;

export async function loadCreditOrders() {
  const { data, error } = await supabase.rpc("list_my_credit_orders");
  if (error) throw error;
  return data as unknown as CreditOrder[];
}
