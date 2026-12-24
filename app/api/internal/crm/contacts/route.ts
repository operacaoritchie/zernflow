import { NextResponse } from "next/server";
import { crmReader, listFlowContacts } from "@/lib/crm-lead";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** People who left a phone in a flow, page by page, for the CRM to import. Signed by the CRM. */
export async function GET(request: Request) {
  const reader = crmReader(request);
  if ("status" in reader) return NextResponse.json({ error: "Unauthorized" }, { status: reader.status });
  const params = new URL(request.url).searchParams;
  const flowId = params.get("flowId") ?? "";
  const cursor = params.get("cursor");
  if (!UUID.test(flowId) || (cursor !== null && !UUID.test(cursor))) {
    return NextResponse.json({ error: "Invalid flowId or cursor" }, { status: 400 });
  }
  try {
    const supabase = await createServiceClient();
    const page = await listFlowContacts(supabase, reader.workspaceId, flowId, cursor);
    if (!page) return NextResponse.json({ error: "Flow not found" }, { status: 404 });
    return NextResponse.json(page);
  } catch (err) {
    console.error("crm contacts:", err);
    return NextResponse.json({ error: "Could not read the contacts" }, { status: 500 });
  }
}
