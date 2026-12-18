import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";

/**
 * Turns a published flow off ("pause"): the flow goes back to draft, its
 * triggers stop matching, and sessions still running are cancelled so nobody
 * keeps receiving messages from it. Publishing again turns everything back on
 * (people who were mid-flow start over, they are not resumed).
 *
 * Nothing is deleted: nodes, edges, versions and history stay as they are.
 */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ flowId: string }> }
) {
  const { flowId } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: membership } = await supabase
    .from("workspace_members")
    .select("workspace_id")
    .eq("user_id", user.id)
    .limit(1)
    .single();
  if (!membership) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const { data: flow, error } = await supabase
    .from("flows")
    .select("id, status")
    .eq("id", flowId)
    .eq("workspace_id", membership.workspace_id)
    .single();
  if (error || !flow) {
    return NextResponse.json({ error: error?.message || "Flow not found" }, { status: 404 });
  }

  // 1. Back to draft. The engine only answers flows that are published.
  const { error: statusError } = await supabase
    .from("flows")
    .update({ status: "draft" })
    .eq("id", flowId)
    .eq("workspace_id", membership.workspace_id);
  if (statusError) {
    return NextResponse.json({ error: statusError.message }, { status: 500 });
  }

  // 2. Triggers (builder rules and Growth-tab rules) stop matching.
  const { error: triggerError } = await supabase
    .from("triggers")
    .update({ is_active: false })
    .eq("flow_id", flowId);
  if (triggerError) {
    console.error("[unpublish] Failed to deactivate triggers:", triggerError);
  }

  // 3. Running sessions are cancelled. A session waiting for a reply would
  //    otherwise be resumed by the contact's next message, and scheduled
  //    delays/timeouts only act on active sessions, so this stops them too.
  //    Members can only read flow_sessions, so this uses the service client;
  //    the flow was already checked against the caller's workspace above.
  const service = await createServiceClient();
  const { data: cancelled, error: sessionError } = await service
    .from("flow_sessions")
    .update({ status: "cancelled" })
    .eq("flow_id", flowId)
    .eq("status", "active")
    .select("id");
  if (sessionError) {
    console.error("[unpublish] Failed to cancel sessions:", sessionError);
  }

  return NextResponse.json({
    ok: true,
    status: "draft",
    cancelled_sessions: cancelled?.length ?? 0,
    warnings: [triggerError && "triggers", sessionError && "sessions"].filter(Boolean),
  });
}
