/**
 * Saves one chunk of an uploaded list. Server only (service role): every query
 * filters by workspace. Uploading never sends anything to anyone.
 *
 * Safe to repeat: people are matched by phone, tags and values are only added
 * when missing, and nothing already saved is overwritten.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types/database";
import { parseListPhone, phoneVariants, storedPhone, type ImportRow } from "@/lib/contact-import";
import { validateFieldValue } from "@/lib/field-validation";

export type ImportDb = SupabaseClient<Database>;

export interface ImportCounts {
  created: number;
  updated: number;
  /** Of the two above, people who asked to stop: saved, but never messaged. */
  optedOut: number;
  /** Rows whose phone the server refused. */
  invalid: number;
}

interface SaveOptions {
  workspaceId: string;
  tagId: string;
  phoneFieldId: string;
  /** Custom field slug → definition, for the extra columns. */
  fieldIds: Map<string, { id: string; type: string }>;
  consentText: string;
  now?: Date;
}

const international = (phone: string) => (phone.startsWith("+") ? phone : `+${phone}`);

export async function saveImportRows(db: ImportDb, input: ImportRow[], o: SaveOptions): Promise<ImportCounts> {
  const now = (o.now ?? new Date()).toISOString();
  const rows = input.flatMap((r) => {
    const p = parseListPhone(international(r.phone));
    return p.ok ? [{ ...r, phone: p.phone, variants: phoneVariants(p.phone) }] : [];
  });
  const counts: ImportCounts = { created: 0, updated: 0, optedOut: 0, invalid: input.length - rows.length };
  if (rows.length === 0) return counts;

  const values = Array.from(new Set(rows.flatMap((r) => r.variants)));
  const [matchRes, optOutRes] = await Promise.all([
    db.rpc("match_contacts_by_phone", { p_workspace: o.workspaceId, p_values: values }),
    db.from("phone_opt_outs").select("phone").eq("workspace_id", o.workspaceId).in("phone", values),
  ]);
  if (matchRes.error) throw new Error(matchRes.error.message);
  if (optOutRes.error) throw new Error(optOutRes.error.message);
  const blocked = new Set((optOutRes.data ?? []).map((r) => r.phone));

  // Oldest contact first: when two share a number, only one gets the tag.
  const matches = [...(matchRes.data ?? [])].sort(
    (a, b) => a.created_at.localeCompare(b.created_at) || a.contact_id.localeCompare(b.contact_id)
  );
  const contactOf = new Map<string, string>();
  for (const m of matches) if (!contactOf.has(m.value)) contactOf.set(m.value, m.contact_id);
  const order = new Map(matches.map((m, i) => [m.contact_id, i] as const).reverse());
  const findContact = (variants: string[]) =>
    variants
      .map((v) => contactOf.get(v))
      .filter((id): id is string => !!id)
      .sort((a, b) => order.get(a)! - order.get(b)!)[0];

  const known = rows.map((r) => ({ ...r, contactId: findContact(r.variants) }));
  const oldIds = Array.from(new Set(known.flatMap((r) => (r.contactId ? [r.contactId] : []))));
  const current = new Map<string, { display_name: string | null; email: string | null; is_subscribed: boolean; opt_in_whatsapp_at: string | null }>();
  if (oldIds.length) {
    const { data, error } = await db
      .from("contacts")
      .select("id, display_name, email, is_subscribed, opt_in_whatsapp_at")
      .eq("workspace_id", o.workspaceId)
      .in("id", oldIds);
    if (error) throw new Error(error.message);
    for (const c of data ?? []) current.set(c.id, c);
  }

  const consent = { opt_in_whatsapp_at: now, opt_in_source: "import", opt_in_text: o.consentText };
  const newContacts: Database["public"]["Tables"]["contacts"]["Insert"][] = [];
  const newIds: string[] = [];
  const people: Array<{ id: string; row: (typeof rows)[number] }> = [];
  const updates: Array<{ id: string; values: Database["public"]["Tables"]["contacts"]["Update"] }> = [];

  for (const r of known) {
    const stopped = r.variants.some((v) => blocked.has(v));
    const c = r.contactId ? current.get(r.contactId) : undefined;
    if (r.contactId && c) {
      const v: Database["public"]["Tables"]["contacts"]["Update"] = {
        ...(!c.display_name && r.name ? { display_name: r.name } : {}),
        ...(!c.email && r.email ? { email: r.email } : {}),
        ...(!stopped && c.is_subscribed && !c.opt_in_whatsapp_at ? consent : {}),
      };
      if (Object.keys(v).length) updates.push({ id: r.contactId, values: v });
      if (stopped || !c.is_subscribed) counts.optedOut++;
      counts.updated++;
      people.push({ id: r.contactId, row: r });
      continue;
    }
    const id = crypto.randomUUID();
    newIds.push(id);
    newContacts.push({
      id,
      workspace_id: o.workspaceId,
      display_name: r.name ?? `+${r.phone}`,
      email: r.email,
      imported_at: now,
      is_subscribed: !stopped,
      ...(stopped
        ? { opt_in_whatsapp_at: null, opt_in_source: null, opt_in_text: null, opt_out_at: now, opt_out_reason: "import_opted_out" }
        : { ...consent, opt_out_at: null, opt_out_reason: null }),
    });
    if (stopped) counts.optedOut++;
    counts.created++;
    people.push({ id, row: r });
  }

  const fieldValues = people.flatMap(({ id, row }) => {
    const extra = Object.entries(row.fields).flatMap(([slug, raw]) => {
      const def = o.fieldIds.get(slug);
      const check = def && def.id !== o.phoneFieldId ? validateFieldValue(def.type as never, raw) : null;
      return def && check?.ok ? [{ contact_id: id, field_id: def.id, value: check.value, source: "import" }] : [];
    });
    // Someone found by a phone saved elsewhere already has the number.
    const phone = current.has(id) ? [] : [{ contact_id: id, field_id: o.phoneFieldId, value: storedPhone(row.phone), source: "import" }];
    return [...phone, ...extra];
  });

  const must = (res: { error: { message: string } | null }) => {
    if (res.error) throw new Error(res.error.message);
  };
  try {
    if (newContacts.length) must(await db.from("contacts").insert(newContacts));
    if (fieldValues.length) {
      must(await db.from("contact_custom_fields").upsert(fieldValues, { onConflict: "contact_id,field_id", ignoreDuplicates: true }));
    }
    const tags = Array.from(new Set(people.map((p) => p.id))).map((contact_id) => ({ contact_id, tag_id: o.tagId }));
    must(await db.from("contact_tags").upsert(tags, { onConflict: "contact_id,tag_id", ignoreDuplicates: true }));
    for (let i = 0; i < updates.length; i += 20) {
      const done = await Promise.all(
        updates.slice(i, i + 20).map((u) => db.from("contacts").update(u.values).eq("workspace_id", o.workspaceId).eq("id", u.id))
      );
      done.forEach(must);
    }
  } catch (err) {
    // A contact without its phone would not be found next time and would come back duplicated.
    if (newIds.length) await db.from("contacts").delete().eq("workspace_id", o.workspaceId).in("id", newIds);
    throw err;
  }
  return counts;
}
