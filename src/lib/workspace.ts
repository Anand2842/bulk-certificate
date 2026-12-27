import { supabase } from "@/integrations/supabase/client";

type Workspace = { id: string; name: string };
// New workspaces get this name until their owner gives the real one.
export const defaultWorkspaceName = "My Organization";
const pending = new Map<string, Promise<Workspace>>();

export function resolveWorkspace(userId: string, preferredTemplate?: string | null): Promise<Workspace> {
  const key = `${userId}:${preferredTemplate ?? ""}`;
  const existing = pending.get(key);
  if (existing) return existing;
  const request = findOrCreateWorkspace(userId, preferredTemplate).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

async function findOrCreateWorkspace(userId: string, preferredTemplate?: string | null): Promise<Workspace> {
  const owned = () => supabase.from("organizations").select("id, name")
    .eq("owner_id", userId).order("created_at", { ascending: true }).limit(20);
  const { data: organizations, error } = await owned();
  if (error) throw error;

  const first = organizations[0];
  if (first) {
    if (organizations.length === 1) return first;
    const templates = () => supabase.from("templates").select("organization_id")
      .in("organization_id", organizations.map(({ id }) => id));
    const preferred = preferredTemplate && /^[0-9a-f-]{36}$/i.test(preferredTemplate)
      ? await templates().eq("id", preferredTemplate).limit(1) : null;
    const latest = preferred?.data?.[0] ? preferred : await templates().order("created_at", { ascending: false }).limit(1);
    return organizations.find(({ id }) => id === latest.data?.[0]?.organization_id) ?? first;
  }

  const name = defaultWorkspaceName;
  const { data: id, error: createError } = await supabase.rpc("create_user_organization", {
    _name: name, _slug: `org-${userId.slice(0, 8)}`, _owner_id: userId,
  });
  if (id) return { id, name };
  const { data: retry } = await owned();
  if (retry?.[0]) return retry[0];
  throw createError ?? new Error("Could not prepare your workspace.");
}
