import { NextRequest, NextResponse } from "next/server";
import { getWorkspace } from "@/lib/workspace";
import { setContactTag } from "@/lib/contact-tags";

export const dynamic = "force-dynamic";

/** POST /api/v1/contacts/:contactId/tags — body: { name, action: "add" | "remove" } */
export async function POST(request: NextRequest, { params }: { params: Promise<{ contactId: string }> }) {
  const { contactId } = await params;
  const { workspace, supabase } = await getWorkspace();

  const body = (await request.json().catch(() => null)) as { name?: unknown; action?: unknown } | null;
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const action = body?.action === "remove" ? "remove" : body?.action === "add" ? "add" : null;
  if (!name || !action) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  const { data: contact } = await supabase
    .from("contacts")
    .select("id")
    .eq("id", contactId)
    .eq("workspace_id", workspace.id)
    .maybeSingle();
  if (!contact) return NextResponse.json({ error: "contact_not_found" }, { status: 404 });

  try {
    return NextResponse.json({ tag: await setContactTag(supabase, workspace.id, contactId, name, action) });
  } catch (err) {
    console.error("contact tag failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "save_failed" }, { status: 500 });
  }
}
