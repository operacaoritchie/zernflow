import { getWorkspace } from "@/lib/workspace";
import { BroadcastsView } from "./broadcasts-view";

export default async function BroadcastsPage() {
  const { workspace, supabase, role } = await getWorkspace();

  const [{ data: broadcasts }, { data: channels }, { data: tags }, { data: fields }] = await Promise.all([
    supabase
      .from("broadcasts")
      .select("*")
      .eq("workspace_id", workspace.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("channels")
      .select("id, platform, display_name, username, is_active")
      .eq("workspace_id", workspace.id)
      .eq("is_active", true)
      .order("created_at", { ascending: true }),
    supabase.from("tags").select("name, contact_tags(count)").eq("workspace_id", workspace.id).order("name"),
    supabase.from("custom_field_definitions").select("slug, name").eq("workspace_id", workspace.id).order("name"),
  ]);
  const audienceTags = ((tags ?? []) as unknown as Array<{ name: string; contact_tags: Array<{ count: number }> | null }>).map((g) => ({
    name: g.name,
    count: g.contact_tags?.[0]?.count ?? 0,
  }));

  return (
    <BroadcastsView
      broadcasts={broadcasts ?? []}
      workspaceId={workspace.id}
      channels={(channels ?? []).filter((c) => c.platform === "instagram" || c.platform === "whatsapp" || c.platform === "facebook")}
      tags={audienceTags}
      fields={fields ?? []}
      canSend={role === "owner" || role === "admin"}
    />
  );
}
