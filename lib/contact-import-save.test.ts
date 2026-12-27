import { describe, expect, it } from "vitest";
import { saveImportRows, type ImportDb } from "./contact-import-save";
import type { ImportRow } from "./contact-import";

type Row = Record<string, unknown>;
const NOW = new Date("2026-12-27T20:00:00Z");
const KEYS: Record<string, string[]> = { contact_custom_fields: ["contact_id", "field_id"], contact_tags: ["contact_id", "tag_id"] };

/** In-memory tables with the real keys; `failOn` makes one write fail. */
function fakeDb(tables: Record<string, Row[]>, failOn?: string) {
  const from = (table: string) => {
    const rows = (tables[table] ??= []);
    const filters: Array<(r: Row) => boolean> = [];
    let act: () => unknown = () => ({ data: rows.filter((r) => filters.every((f) => f(r))), error: null });
    const q = {
      select: () => q,
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
      in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
      insert: (v: Row[]) => ((act = () => (failOn === table ? { data: null, error: { message: "boom" } } : (rows.push(...v), { data: null, error: null }))), q),
      upsert: (v: Row[], o: { ignoreDuplicates?: boolean }) => ((act = () => {
        if (failOn === table) return { data: null, error: { message: "boom" } };
        for (const x of v) {
          const cur = rows.find((r) => KEYS[table].every((k) => r[k] === x[k]));
          if (!cur) rows.push({ ...x });
          else if (!o.ignoreDuplicates) Object.assign(cur, x);
        }
        return { data: null, error: null };
      }), q),
      update: (v: Row) => ((act = () => (rows.filter((r) => filters.every((f) => f(r))).forEach((r) => Object.assign(r, v)), { data: null, error: null })), q),
      delete: () => ((act = () => { for (const r of rows.filter((x) => filters.every((f) => f(x)))) rows.splice(rows.indexOf(r), 1); return { data: null, error: null }; }), q),
      then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve().then(() => act()).then(ok, no),
    };
    return q;
  };
  const rpc = async (_: string, a: { p_values: string[] }) => ({
    data: (tables.contact_custom_fields ?? []).filter((f) => f.field_id === "phone" && a.p_values.includes(f.value as string))
      .map((f) => ({ contact_id: f.contact_id, value: f.value, created_at: (tables.contacts.find((c) => c.id === f.contact_id) as Row).created_at })),
    error: null,
  });
  return { from, rpc } as unknown as ImportDb;
}

const row = (phone: string, x: Partial<ImportRow> = {}): ImportRow => ({ line: 2, name: null, phone, email: null, fields: {}, ...x });
const opts = { workspaceId: "w", tagId: "t1", phoneFieldId: "phone", fieldIds: new Map([["cidade", { id: "city", type: "text" }]]), consentText: "Tenho autorização", now: NOW };
const save = (tables: Record<string, Row[]>, rows: ImportRow[], failOn?: string) => saveImportRows(fakeDb(tables, failOn), rows, opts);
const existing = (): Record<string, Row[]> => ({
  contacts: [{ id: "c1", workspace_id: "w", display_name: "Ana Lima", email: null, is_subscribed: true, opt_in_whatsapp_at: null, created_at: "2026-11-01" }],
  contact_custom_fields: [{ contact_id: "c1", field_id: "phone", value: "85999998888" }, { contact_id: "c1", field_id: "city", value: "Fortaleza" }],
  contact_tags: [],
  phone_opt_outs: [],
});

describe("saving a list", () => {
  it("creates people with phone, tag and consent, marked as uploaded", async () => {
    const t: Record<string, Row[]> = { contacts: [] };
    const r = await save(t, [row("5585999998888", { name: "Ana", email: "a@x.com", fields: { cidade: "Sobral" } }), row("14155552671")]);
    expect(r).toEqual({ created: 2, updated: 0, optedOut: 0, invalid: 0 });
    expect(t.contacts[0]).toMatchObject({ workspace_id: "w", display_name: "Ana", email: "a@x.com", is_subscribed: true, imported_at: NOW.toISOString(), opt_in_whatsapp_at: NOW.toISOString(), opt_in_source: "import", opt_in_text: "Tenho autorização" });
    expect(t.contacts[1].display_name).toBe("+14155552671");
    const id = t.contacts[0].id;
    expect(t.contact_custom_fields.filter((f) => f.contact_id === id).map((f) => [f.field_id, f.value, f.source])).toEqual([["phone", "5585999998888", "import"], ["city", "Sobral", "import"]]);
    expect(t.contact_custom_fields.some((f) => f.value === "+14155552671")).toBe(true);
    expect(t.contact_tags.map((x) => x.tag_id)).toEqual(["t1", "t1"]);
  });
  it("adds the tag to someone already there and never overwrites what is saved", async () => {
    const t = existing();
    const r = await save(t, [row("558599998888", { name: "Outro nome", email: "ana@x.com", fields: { cidade: "Sobral" } })]);
    expect(r).toEqual({ created: 0, updated: 1, optedOut: 0, invalid: 0 });
    expect(t.contacts.length).toBe(1);
    expect(t.contacts[0]).toMatchObject({ display_name: "Ana Lima", email: "ana@x.com", opt_in_whatsapp_at: NOW.toISOString() });
    expect(t.contacts[0]).not.toHaveProperty("imported_at");
    expect(t.contact_custom_fields.map((f) => f.value)).toEqual(["85999998888", "Fortaleza"]);
    expect(t.contact_tags).toEqual([{ contact_id: "c1", tag_id: "t1" }]);
  });
  it("tags one contact when two have the same number, so nobody gets the message twice", async () => {
    const t = existing();
    t.contacts.push({ id: "c0", workspace_id: "w", display_name: "Ana antiga", created_at: "2026-10-01" });
    t.contact_custom_fields.push({ contact_id: "c0", field_id: "phone", value: "5585999998888" });
    await save(t, [row("5585999998888")]);
    expect(t.contact_tags).toEqual([{ contact_id: "c0", tag_id: "t1" }]);
  });
  it("keeps who asked to leave out, in either form of the number", async () => {
    const t = existing();
    t.phone_opt_outs.push({ workspace_id: "w", phone: "558588887777" }, { workspace_id: "w", phone: "5585999998888" });
    const r = await save(t, [row("5585988887777"), row("5585999998888")]);
    expect(r.optedOut).toBe(2);
    expect(t.contacts[1]).toMatchObject({ is_subscribed: false, opt_in_whatsapp_at: null, opt_out_reason: "import_opted_out" });
    expect(t.contacts[0].opt_in_whatsapp_at).toBeNull();
  });
  it("does not record consent for a contact who unsubscribed", async () => {
    const t = existing();
    t.contacts[0].is_subscribed = false;
    const r = await save(t, [row("5585999998888")]);
    expect(r.optedOut).toBe(1);
    expect(t.contacts[0].opt_in_whatsapp_at).toBeNull();
  });
  it("checks the phones again and skips field values of the wrong type", async () => {
    const t: Record<string, Row[]> = { contacts: [] };
    const db = fakeDb(t);
    const r = await saveImportRows(db, [row("123"), row("5585999998888", { fields: { idade: "vinte" } })], { ...opts, fieldIds: new Map([["idade", { id: "age", type: "number" }]]) });
    expect(r).toEqual({ created: 1, updated: 0, optedOut: 0, invalid: 1 });
    expect(t.contact_custom_fields.map((f) => f.field_id)).toEqual(["phone"]);
  });
  it("leaves no half-saved people when a write fails", async () => {
    const t: Record<string, Row[]> = { contacts: [] };
    let msg = "";
    try { await save(t, [row("5585999998888")], "contact_custom_fields"); } catch (e) { msg = (e as Error).message; }
    expect(msg).toMatch(/boom/);
    expect(t.contacts).toEqual([]);
  });
});
