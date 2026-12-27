import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { getWorkspace } from "@/lib/workspace";
import { getT } from "@/lib/i18n/server";
import { IMPORT_CHUNK, IMPORT_MAX_ROWS, type ImportRow } from "@/lib/contact-import";
import { saveImportRows } from "@/lib/contact-import-save";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PHONE_SLUG = "telefone";

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const count = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? Math.min(v, IMPORT_MAX_ROWS) : 0);
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Only the known keys, with bounded sizes; phones are checked again when saving. */
function toRow(raw: unknown): ImportRow {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const fields = (r.fields && typeof r.fields === "object" && !Array.isArray(r.fields) ? r.fields : {}) as Record<string, unknown>;
  return {
    line: count(r.line),
    name: text(r.name, 200) || null,
    phone: text(r.phone, 20),
    email: text(r.email, 200) || null,
    fields: Object.fromEntries(Object.entries(fields).slice(0, 50).map(([k, v]) => [k, text(v, 1000)]).filter(([, v]) => v)),
  };
}

/**
 * POST /api/v1/contacts/import — owners and admins only. Never sends messages.
 *
 * 1. `{ action: "start", tagName, consent: true, fileName?, totalRows, rejected }`
 *    records who uploaded what, with which consent, and returns `importId`.
 * 2. `{ action: "rows", importId, rows }` saves up to 200 rows at a time.
 */
export async function POST(request: NextRequest) {
  const { user, workspace, role } = await getWorkspace();
  if (role !== "owner" && role !== "admin") return fail("forbidden", 403);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return fail("invalid_body", 400);
  const db = await createServiceClient();

  if (body.action === "start") {
    const tagName = text(body.tagName, 60);
    const totalRows = count(body.totalRows);
    if (!tagName) return fail("tag_required", 400);
    if (body.consent !== true) return fail("consent_required", 400);
    if (!totalRows) return fail("no_rows", 400);

    const { data: tags, error: tagsError } = await db.from("tags").select("id, name").eq("workspace_id", workspace.id).limit(1000);
    if (tagsError) return fail(tagsError.message, 500);
    let tag = (tags ?? []).find((x) => x.name.toLowerCase() === tagName.toLowerCase());
    if (!tag) {
      const { data, error } = await db.from("tags").insert({ workspace_id: workspace.id, name: tagName }).select("id, name").single();
      if (error) return fail(error.message, 500);
      tag = data;
    }

    const t = await getT("contacts.importList");
    const { data: record, error } = await db
      .from("contact_imports")
      .insert({
        workspace_id: workspace.id,
        user_id: user.id,
        tag_id: tag.id,
        tag_name: tag.name,
        file_name: text(body.fileName, 200) || null,
        consent_text: t("consent"), // from the server, so the record holds the real sentence
        total_rows: totalRows,
        rejected_count: count(body.rejected),
      })
      .select("id")
      .single();
    if (error) return fail(error.message, 500);
    return NextResponse.json({ importId: record.id, tagId: tag.id });
  }

  if (body.action === "rows") {
    const importId = text(body.importId, 36);
    if (!UUID.test(importId)) return fail("invalid_import", 400);
    if (!Array.isArray(body.rows) || body.rows.length === 0 || body.rows.length > IMPORT_CHUNK) return fail("invalid_rows", 400);

    const [recordRes, defsRes] = await Promise.all([
      db.from("contact_imports").select("*").eq("id", importId).eq("workspace_id", workspace.id).eq("user_id", user.id).maybeSingle(),
      db.from("custom_field_definitions").select("id, slug, type").eq("workspace_id", workspace.id),
    ]);
    const record = recordRes.data;
    if (!record?.tag_id) return fail("invalid_import", 404);

    const defs = defsRes.data ?? [];
    let phoneField = defs.find((d) => d.slug === PHONE_SLUG && d.type === "phone") ?? defs.find((d) => d.type === "phone");
    if (!phoneField) {
      const { data, error } = await db
        .from("custom_field_definitions")
        .insert({ workspace_id: workspace.id, name: "Telefone", slug: PHONE_SLUG, type: "phone" })
        .select("id, slug, type")
        .single();
      if (error) return fail(error.message, 500);
      phoneField = data;
    }

    try {
      const result = await saveImportRows(db, body.rows.map(toRow), {
        workspaceId: workspace.id,
        tagId: record.tag_id,
        phoneFieldId: phoneField.id,
        fieldIds: new Map(defs.map((d) => [d.slug, { id: d.id, type: d.type }])),
        consentText: record.consent_text,
      });
      await db
        .from("contact_imports")
        .update({
          created_count: record.created_count + result.created,
          updated_count: record.updated_count + result.updated,
          opted_out_count: record.opted_out_count + result.optedOut,
          rejected_count: record.rejected_count + result.invalid,
        })
        .eq("id", record.id);
      return NextResponse.json(result);
    } catch (err) {
      console.error("contact import failed:", err instanceof Error ? err.message : err);
      return fail("save_failed", 500);
    }
  }

  return fail("invalid_action", 400);
}
