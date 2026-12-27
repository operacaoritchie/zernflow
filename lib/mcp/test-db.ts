/** Tiny in-memory stand-in for the Supabase client, for tests only. */
type Row = Record<string, unknown>;

/** Tables whose real primary key is a pair of columns: they have no `id`, and asking for one is an error. */
const PAIR_KEYS: Record<string, string[]> = {
  contact_custom_fields: ["contact_id", "field_id"],
  contact_tags: ["contact_id", "tag_id"],
};

export function fakeDb(tables: Record<string, Row[]>) {
  let seq = 0;
  const writes: Array<{ table: string; op: "insert" | "update" | "upsert"; values: unknown }> = [];

  const from = (table: string) => {
    const rows = (tables[table] ??= []);
    let op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
    const pair = PAIR_KEYS[table];
    let badColumn = false;
    const uses = (column: string) => {
      if (pair && column.trim() === "id") badColumn = true;
    };
    let payload: unknown;
    const filters: Array<(r: Row) => boolean> = [];
    let one: "single" | "maybe" | null = null;

    const exec = () => {
      if (badColumn) return { data: null, error: { message: `column ${table}.id does not exist` } };
      if (op === "upsert") {
        for (const v of (Array.isArray(payload) ? payload : [payload]) as Row[]) {
          const cur = pair && rows.find((r) => pair.every((k) => r[k] === v[k]));
          if (cur) Object.assign(cur, v);
          else rows.push({ ...v });
        }
        writes.push({ table, op, values: payload });
        return finish(rows);
      }
      if (op === "insert") {
        const list = (Array.isArray(payload) ? payload : [payload]) as Row[];
        const made = list.map((v) => ({ ...(pair ? {} : { id: `gen-${++seq}` }), created_at: "2026-11-28T12:00:00.000Z", updated_at: "2026-11-28T12:00:00.000Z", ...v }));
        rows.push(...made);
        writes.push({ table, op, values: payload });
        return finish(made);
      }
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      if (op === "delete") {
        for (const r of hit) rows.splice(rows.indexOf(r), 1);
        return finish(hit);
      }
      if (op === "update") {
        hit.forEach((r) => Object.assign(r, payload));
        writes.push({ table, op, values: payload });
      }
      return finish(hit);
    };
    const finish = (list: Row[]) => {
      if (one === "single") return list.length === 1 ? { data: list[0], error: null } : { data: null, error: { message: "row not found" } };
      if (one === "maybe") return { data: list[0] ?? null, error: null };
      return { data: list, error: null };
    };

    const q: Record<string, unknown> = {
      select: (cols?: string) => (cols?.split(",").forEach(uses), q),
      upsert: (v: unknown) => ((op = "upsert"), (payload = v), q),
      insert: (v: unknown) => ((op = "insert"), (payload = v), q),
      delete: () => ((op = "delete"), q),
      update: (v: unknown) => ((op = "update"), (payload = v), q),
      eq: (k: string, v: unknown) => (uses(k), filters.push((r) => r[k] === v), q),
      neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
      in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
      limit: () => q,
      order: () => q,
      range: () => q,
      single: () => ((one = "single"), q),
      maybeSingle: () => ((one = "maybe"), q),
      then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(exec()).then(res, rej),
    };
    return q;
  };

  return { from, tables, writes };
}
