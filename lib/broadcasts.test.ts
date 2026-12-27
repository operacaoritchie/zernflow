import { describe, expect, it } from "vitest";
import { buildAudience, deliverBroadcastRecipient } from "./broadcasts";
import { resolveSegmentContacts } from "./broadcast-segment";
import { fillPlaceholders, loadContactFacts } from "./send-context";
import { tagFilter } from "./broadcast-draft";
import { DEFAULT_SENDING_SETTINGS } from "./workspace-settings";

type Row = Record<string, unknown>;

/** In-memory tables; `failOn` makes reading one table fail. */
function fakeDb(tables: Record<string, Row[]>, failOn?: string) {
  const from = (table: string) => {
    const rows = (tables[table] ??= []);
    const filters: Array<(r: Row) => boolean> = [];
    let act: "select" | "update" | "insert" | "upsert" = "select";
    let value: Row | Row[] = {};
    let one = false;
    let slice: [number, number] | null = null;
    let count = false;
    const run = () => {
      if (failOn === table) return { data: null, error: { message: "boom" }, count: null };
      if (act === "insert" || act === "upsert") {
        const list = (Array.isArray(value) ? value : [value]).map((v) => ({ ...(table === "contact_tags" ? {} : { id: `new-${rows.length + 1}` }), ...v }));
        for (const v of list) if (!(act === "upsert" && table === "contact_tags" && rows.some((r) => r.contact_id === (v as Row).contact_id && r.tag_id === (v as Row).tag_id))) rows.push(v);
        return { data: one ? list[0] : list, error: null };
      }
      let hit = rows.filter((r) => filters.every((f) => f(r)));
      if (act === "update") hit.forEach((r) => Object.assign(r, value));
      if (slice) hit = hit.slice(slice[0], slice[1] + 1);
      if (count) return { data: null, error: null, count: hit.length };
      return { data: one ? hit[0] ?? null : hit, error: null };
    };
    const q: Record<string, unknown> = {
      select: (_: string, o?: { head?: boolean }) => ((count = !!o?.head), q),
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
      ilike: (k: string, v: string) => (filters.push((r) => String(r[k]).toLowerCase() === v.toLowerCase()), q),
      in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
      update: (v: Row) => ((act = "update"), (value = v), q),
      insert: (v: Row | Row[]) => ((act = "insert"), (value = v), q),
      upsert: (v: Row | Row[]) => ((act = "upsert"), (value = v), q),
      order: () => q,
      limit: () => q,
      range: (a: number, b: number) => ((slice = [a, b]), q),
      single: () => ((one = true), q),
      maybeSingle: () => ((one = true), q),
      then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, no),
    };
    return q;
  };
  return { from, rpc: async () => ({ data: null, error: null }), tables } as never;
}

const W = "w";
const phoneField = (contact_id: string, value: string) => ({ contact_id, value, custom_field_definitions: { slug: "telefone", type: "phone" } });
const person = (id: string, display_name: string | null = id) => ({ id, workspace_id: W, display_name, is_subscribed: true, opt_in_whatsapp_at: null });
const channel = { id: "wa", platform: "whatsapp", isActive: true, lateAccountId: "acc" } as never;
const settings = { ...DEFAULT_SENDING_SETTINGS, quietHours: null };
const template = { templateName: "convite", templateLanguage: "pt_BR", params: ["{{first_name|tudo bem}}", "{{cidade}}"] };
const broadcast = (x: Row = {}) => ({ id: "b", workspace_id: W, channel_id: "wa", segment_filter: tagFilter(["lead"], ["aluno"]), message_content: {}, template: { ...template, params: ["{{first_name|tudo bem}}"] }, status: "sending", ...x }) as never;
const base = (): Record<string, Row[]> => ({
  contacts: [person("a", "Ana Lima"), person("b"), person("c"), person("d")],
  tags: [{ id: "t1", workspace_id: W, name: "lead" }, { id: "t2", workspace_id: W, name: "aluno" }],
  contact_tags: [{ contact_id: "a", tag_id: "t1" }, { contact_id: "b", tag_id: "t1" }, { contact_id: "c", tag_id: "t1" }, { contact_id: "c", tag_id: "t2" }],
  contact_custom_fields: [phoneField("a", "85999998888"), phoneField("b", "85988887777"), phoneField("c", "85977776666")],
});

describe("who gets a broadcast", () => {
  it("is who has the tag and not the excluded one", async () => {
    expect(await resolveSegmentContacts(fakeDb(base()), W, tagFilter(["lead"], ["aluno"]))).toEqual(["a", "b"]);
  });
  it("stops instead of ignoring an exclusion it could not read", async () => {
    let msg = "";
    try { await resolveSegmentContacts(fakeDb(base(), "contact_tags"), W, tagFilter(["lead"], ["aluno"])); } catch (e) { msg = (e as Error).message; }
    expect(msg).toMatch(/boom/);
  });
  const rule = (field: string, value: string, operator = "equals") => ({ combinator: "and", groups: [{ combinator: "and", rules: [{ field, operator, value }] }] });
  it("understands a tag saved by its id, so an exclusion is never lost", async () => {
    const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
    const t = base();
    t.tags[1].id = id;
    t.contact_tags[3].tag_id = id;
    expect(await resolveSegmentContacts(fakeDb(t), W, rule("has_tag", id))).toEqual(["c"]);
    expect(await resolveSegmentContacts(fakeDb(t), W, rule("missing_tag", id))).toEqual(["a", "b", "d"]);
  });
  it("understands the custom field rule the way the filter screen writes it", async () => {
    const t = base();
    t.custom_field_definitions = [{ id: "f", workspace_id: W, slug: "cidade" }];
    t.contact_custom_fields.push({ contact_id: "b", field_id: "f", value: "Sobral" } as never);
    expect(await resolveSegmentContacts(fakeDb(t), W, rule("custom_field", "cidade::Sobral"))).toEqual(["b"]);
    expect(await resolveSegmentContacts(fakeDb(t), W, rule("custom_field", "cidade:Sobral"))).toEqual(["b"]);
  });
  it("reaches nobody with a rule that was left incomplete", async () => {
    expect(await resolveSegmentContacts(fakeDb(base()), W, rule("missing_tag", ""))).toEqual([]);
    expect(await resolveSegmentContacts(fakeDb(base()), W, rule("last_interaction", "", "after"))).toEqual([]);
    expect(await resolveSegmentContacts(fakeDb(base()), W, rule("nonsense", "x"))).toEqual([]);
  });
  it("sends once to a number saved in two contacts, with or without the ninth digit", async () => {
    const t = base();
    t.contact_custom_fields[1].value = "558599998888";
    const r = await buildAudience(fakeDb(t), broadcast(), channel, settings);
    expect(r.eligible.map((e) => e.contactId)).toEqual(["a"]);
    expect(r.skippedByReason).toEqual({ duplicate_phone: 1 });
  });
  it("respects SAIR from the same number written without the ninth digit", async () => {
    const t = base();
    t.phone_opt_outs = [{ workspace_id: W, phone: "558599998888" }];
    const r = await buildAudience(fakeDb(t), broadcast(), channel, settings);
    expect(r.eligible.map((e) => e.contactId)).toEqual(["b"]);
    expect(r.skippedByReason).toEqual({ phone_opted_out: 1 });
  });
  it("leaves out who would get a template with an empty variable, which WhatsApp refuses", async () => {
    const t = base();
    t.contact_custom_fields.push({ contact_id: "a", value: "Sobral", custom_field_definitions: { slug: "cidade", type: "text" } });
    const r = await buildAudience(fakeDb(t), broadcast({ template }), channel, settings);
    expect(r.eligible.map((e) => e.contactId)).toEqual(["a"]);
    expect(r.skippedByReason).toEqual({ empty_variable: 1 });
  });
});

describe("WhatsApp permission", () => {
  it("counts who would get a template without a recorded permission", async () => {
    const t = base();
    t.contacts[1].opt_in_whatsapp_at = "2026-12-01T00:00:00Z";
    const r = await buildAudience(fakeDb(t), broadcast(), channel, settings);
    expect(r.eligible.length).toBe(2);
    expect(r.withoutConsent).toBe(1);
  });
  it("leaves them out when the workspace requires it", async () => {
    const t = base();
    t.contacts[1].opt_in_whatsapp_at = "2026-12-01T00:00:00Z";
    const r = await buildAudience(fakeDb(t), broadcast(), channel, { ...settings, requireWhatsAppConsent: true });
    expect(r.eligible.map((e) => e.contactId)).toEqual(["b"]);
    expect(r.withoutConsent).toBe(0);
  });
});

describe("filling variables", () => {
  it("uses the text after | when the field is empty", () => {
    expect(fillPlaceholders("Oi, {{first_name|tudo bem}}!", {})).toBe("Oi, tudo bem!");
    expect(fillPlaceholders("Oi, {{first_name|tudo bem}}!", { first_name: "Ana" })).toBe("Oi, Ana!");
    expect(fillPlaceholders("{{x}}", {})).toBe("");
  });
  it("does not greet people by phone number, and keeps the title of a doctor", async () => {
    const t = { contacts: [person("a", "+5585999998888"), person("b", "Dra. Fernanda Lima"), person("c", "Ana Lima")] };
    const f = await loadContactFacts(fakeDb(t), W, ["a", "b", "c"]);
    expect(f.get("a")!.variables.first_name).toBeUndefined();
    expect(f.get("a")!.variables.contact_name).toBeUndefined();
    expect(f.get("b")!.variables.first_name).toBe("Dra. Fernanda");
    expect(f.get("c")!.variables.first_name).toBe("Ana");
  });
});

describe("delivering", () => {
  const setup = (content: Row) => {
    const t = base();
    const b = broadcast({ message_content: content });
    t.broadcasts = [b as unknown as Row];
    t.channels = [{ id: "wa", platform: "whatsapp", is_active: true, late_account_id: "acc" }];
    t.workspaces = [{ id: W, settings: { quiet_hours: null }, late_api_key_encrypted: "k" }];
    t.broadcast_recipients = [{ id: "r", broadcast_id: "b", contact_id: "a", channel_id: "wa", status: "pending", broadcasts: b }];
    return t;
  };
  it("tags who received it, creating the tag, and marks the send", async () => {
    const t = setup({ tagOnSent: "convite-recebeu" });
    const real = globalThis.fetch;
    let body = "";
    globalThis.fetch = (async (_: unknown, i?: { body?: string }) => { body = String(i?.body); return new Response(JSON.stringify({ messageId: "m1" }), { status: 200 }); }) as never;
    try { await deliverBroadcastRecipient(fakeDb(t), { broadcastId: "b", recipientId: "r" }); } finally { globalThis.fetch = real; }
    expect(body).toContain('"Ana"');
    expect(t.broadcast_recipients[0].status).toBe("sent");
    const tag = t.tags.find((x) => x.name === "convite-recebeu") as Row;
    expect(t.contact_tags.some((x) => x.contact_id === "a" && x.tag_id === tag.id)).toBe(true);
  });
  it("keeps the send as sent when the tag cannot be saved", async () => {
    const t = setup({ tagOnSent: "convite-recebeu" });
    const real = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ messageId: "m1" }), { status: 200 })) as never;
    const err = console.error; console.error = () => {};
    try { await deliverBroadcastRecipient(fakeDb(t, "contact_tags"), { broadcastId: "b", recipientId: "r" }); } finally { globalThis.fetch = real; console.error = err; }
    expect(t.broadcast_recipients[0].status).toBe("sent");
  });
});
