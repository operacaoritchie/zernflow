import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types/database";

/** Loaded on use: the dispatcher needs the server's service client. */
function notify(workspaceId: string, event: "tag.added" | "tag.removed", data: Record<string, unknown>) {
  import("@/lib/webhook-dispatcher").then((m) => m.dispatchWebhookEvent(workspaceId, event, data)).catch(() => {});
}

/**
 * Adds or removes one tag, by name (capitalization ignored). Adding creates
 * the tag when it does not exist. The caller has checked that the contact
 * belongs to the workspace.
 */
export async function setContactTag(
  db: SupabaseClient<Database>,
  workspaceId: string,
  contactId: string,
  tagName: string,
  action: "add" | "remove"
): Promise<{ id: string; name: string; color: string | null } | null> {
  const name = tagName.trim().slice(0, 60);
  if (!name) throw new Error("tag name is empty");

  const { data: tags, error } = await db.from("tags").select("id, name, color").eq("workspace_id", workspaceId).limit(1000);
  if (error) throw new Error(error.message);
  let tag = (tags ?? []).find((t) => t.name.toLowerCase() === name.toLowerCase()) ?? null;

  if (!tag) {
    if (action === "remove") return null;
    const created = await db
      .from("tags")
      .upsert({ workspace_id: workspaceId, name }, { onConflict: "workspace_id,name" })
      .select("id, name, color")
      .single();
    if (created.error) throw new Error(created.error.message);
    tag = created.data;
  }

  const res =
    action === "add"
      ? await db.from("contact_tags").upsert({ contact_id: contactId, tag_id: tag.id }, { onConflict: "contact_id,tag_id", ignoreDuplicates: true })
      : await db.from("contact_tags").delete().eq("contact_id", contactId).eq("tag_id", tag.id);
  if (res.error) throw new Error(res.error.message);

  notify(workspaceId, action === "add" ? "tag.added" : "tag.removed", { contactId, tagId: tag.id, tagName: tag.name });
  return tag;
}
