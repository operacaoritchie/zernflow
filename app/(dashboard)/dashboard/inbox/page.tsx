import { getWorkspace } from "@/lib/workspace";
import { parseConversationParam, withRequested } from "@/lib/inbox-link";
import { InboxView } from "./inbox-view";

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<{ conversation?: string | string[] }>;
}) {
  const { workspace, supabase } = await getWorkspace();
  const requestedId = parseConversationParam((await searchParams).conversation);

  const { data: recent } = await supabase
    .from("conversations")
    .select("*, contacts(*)")
    .eq("workspace_id", workspace.id)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(50);

  // A link from the Início panel may point to a conversation older than the 50 listed.
  let conversations = recent ?? [];
  if (requestedId && !conversations.some((c) => c.id === requestedId)) {
    const { data: requested } = await supabase
      .from("conversations")
      .select("*, contacts(*)")
      .eq("workspace_id", workspace.id)
      .eq("id", requestedId)
      .maybeSingle();
    conversations = withRequested(conversations, requested ?? null);
  }

  return (
    <InboxView
      conversations={conversations}
      workspaceId={workspace.id}
      initialConversationId={requestedId}
    />
  );
}
