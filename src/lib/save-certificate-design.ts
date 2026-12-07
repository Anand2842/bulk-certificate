import { supabase } from "@/integrations/supabase/client";
import { designSettings, pendingDesignPrefix, type CertificateDesign, type SavedDesign } from "@/lib/certificate-designs";

async function designUuid(key: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes.subarray(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function builtInTemplateId(organizationId: string, design: CertificateDesign) {
  return designUuid(`certifypro:design:v1:${organizationId}:${design.id}`);
}

export async function saveCertificateDesign(design: CertificateDesign, organizationId: string, userId: string): Promise<SavedDesign> {
  const id = await builtInTemplateId(organizationId, design);
  const pendingName = pendingDesignPrefix + design.id;
  const columns = "id, name, background_url, width_px, height_px";

  async function readTemplate() {
    const { data, error } = await supabase.from("templates").select(columns)
      .eq("organization_id", organizationId).eq("id", id).maybeSingle();
    if (error) throw error;
    return data;
  }

  const saved = await readTemplate();
  if (saved && saved.name !== pendingName) return saved;

  if (!saved) {
    const { error } = await supabase.from("templates").upsert({
      id, name: pendingName, organization_id: organizationId, created_by: userId,
      background_url: design.artwork, ...designSettings,
    }, { onConflict: "id", ignoreDuplicates: true });
    if (error) throw error;
  }

  const ready = await readTemplate();
  if (ready && ready.name !== pendingName) return ready;

  // The stable field IDs make retrying a partially saved design safe.
  const fields = await Promise.all(design.fields.map(async ({ id: key, ...field }, index) => ({
    ...field,
    id: await designUuid(`${id}:${key}`),
    template_id: id,
    sort_order: index,
  })));
  const { error: fieldsError } = await supabase.from("template_fields").upsert(fields, {
    onConflict: "id", ignoreDuplicates: true,
  });
  if (fieldsError) throw fieldsError;

  const { error } = await supabase.from("templates").update({ name: design.name }).eq("id", id).eq("name", pendingName);
  if (error) throw error;
  const template = await readTemplate();
  if (!template) throw new Error("Could not save this design.");
  return template;
}
