import { NextResponse } from "next/server";
import { crmReader, listFlowsForCrm } from "@/lib/crm-lead";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Flows of the linked workspace, for the CRM to choose each one's destination. Signed by the CRM. */
export async function GET(request: Request) {
  const reader = crmReader(request);
  if ("status" in reader) return NextResponse.json({ error: "Unauthorized" }, { status: reader.status });
  try {
    const supabase = await createServiceClient();
    return NextResponse.json({ flows: await listFlowsForCrm(supabase, reader.workspaceId) });
  } catch (err) {
    console.error("crm flows:", err);
    return NextResponse.json({ error: "Could not read the flows" }, { status: 500 });
  }
}
