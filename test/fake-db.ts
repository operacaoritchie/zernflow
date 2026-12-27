/** Minimal in-memory stand-in for the supabase-js query builder: only what the CRM link reads and writes. */
type Row = Record<string, unknown>;

export function fakeDb(tables: Record<string, Row[]>, failOn: string[] = []) {
  function query(table: string) {
    let rows = [...(tables[table] ?? [])];
    let patch: Row | null = null;
    const error = failOn.includes(table) ? { message: `${table} down` } : null;
    const result = () => {
      if (patch && !error) rows.forEach((r) => Object.assign(r, patch));
      return { data: error ? null : rows, error };
    };
    const api: Record<string, any> = {
      select: () => api,
      insert: (row: Row) => {
        if (!error) (tables[table] ??= []).push({ id: `new-${(tables[table] ?? []).length}`, ...row });
        rows = error ? [] : [tables[table][tables[table].length - 1]];
        return api;
      },
      // No conflict handling: enough for tests that write each row once.
      upsert: (row: Row) => api.insert(row),
      update: (row: Row) => ((patch = row), api),
      eq: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === v)), api),
      neq: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] !== v)), api),
      gt: (k: string, v: string) => ((rows = rows.filter((r) => String(r[k]) > v)), api),
      in: (k: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(r[k]))), api),
      order: (k: string, o?: { ascending?: boolean }) => {
        rows.sort((a, b) => String(a[k]).localeCompare(String(b[k])) * (o?.ascending === false ? -1 : 1));
        return api;
      },
      limit: (n: number) => ((rows = rows.slice(0, n)), api),
      // Go through result() so update(...).single() applies the patch, like supabase-js.
      maybeSingle: async () => ({ data: result().data?.[0] ?? null, error }),
      single: async () => ({ data: result().data?.[0] ?? null, error }),
      then: (ok: (v: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(ok),
    };
    return api;
  }
  return { from: query, tables } as never as { from: typeof query; tables: typeof tables };
}
