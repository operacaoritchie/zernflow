import { NextRequest, NextResponse } from "next/server";
import { getWorkspace } from "@/lib/workspace";
import { hasSegmentRules, resolveSegmentContacts } from "@/lib/broadcast-segment";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * POST /api/v1/broadcasts/audience — body: { filter }
 * How many contacts a filter matches, before a channel or message is chosen.
 * A filter without rules counts nobody: "everyone" is `{ filter: null }`.
 */
export async function POST(request: NextRequest) {
  const { workspace, supabase } = await getWorkspace();
  const body = (await request.json().catch(() => null)) as { filter?: unknown } | null;
  if (!body || !("filter" in body)) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  if (body.filter !== null && !hasSegmentRules(body.filter)) return NextResponse.json({ total: 0 });
  try {
    const ids = await resolveSegmentContacts(supabase, workspace.id, body.filter);
    return NextResponse.json({ total: ids.length });
  } catch (err) {
    console.error("broadcast audience failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "audience_failed" }, { status: 500 });
  }
}
