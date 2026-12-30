import { supabase } from "@/integrations/supabase/client";

/** Calls an Edge Function and throws the message it wrote for people, or the fallback. */
export async function callFunction<T>(name: string, body: Record<string, unknown>, fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (!error) return data as T;
  const response = "context" in error && error.context instanceof Response ? error.context : null;
  const detail = await response?.json().catch(() => null);
  throw new Error(typeof detail?.error === "string" ? detail.error : fallback);
}
