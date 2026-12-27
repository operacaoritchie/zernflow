/**
 * Contact lists (CSV or pasted numbers): reading, matching columns and
 * checking phones. Pure and shared by the screen (preview) and the server,
 * which checks every phone again. Saving lives in contact-import-save.ts.
 */

export const IMPORT_MAX_ROWS = 10_000;
/** Rows sent per request: small enough to finish well inside a function's time limit. */
export const IMPORT_CHUNK = 200;
export const IMPORT_MAX_BYTES = 5_000_000;

// ── Phones ───────────────────────────────────────────────────────────────────

export type PhoneProblem = "empty" | "invalid" | "scientific";

/**
 * Stricter than normalizeWhatsAppPhone: a typo in a list does not bother one
 * person at the other end, it messages a stranger. Without a "+" only complete
 * Brazilian numbers are accepted.
 */
export function parseListPhone(raw: string | null | undefined): { ok: true; phone: string } | { ok: false; reason: PhoneProblem } {
  const text = (raw ?? "").trim();
  if (!text) return { ok: false, reason: "empty" };
  // Excel turns long numbers into 5,58599E+12 and drops the last digits.
  if (/\d\s*e\s*\+?\s*\d/i.test(text)) return { ok: false, reason: "scientific" };
  if (!/^\+?[\d\s().\-/]+$/.test(text)) return { ok: false, reason: "invalid" };

  const international = /^(\+|00)/.test(text);
  let d = text.replace(/\D/g, "").replace(/^00/, "");
  if (international) {
    if (d.startsWith("55")) return isBrazilian(d) ? { ok: true, phone: d } : { ok: false, reason: "invalid" };
    return /^[1-9]\d{9,14}$/.test(d) ? { ok: true, phone: d } : { ok: false, reason: "invalid" };
  }
  d = d.replace(/^0/, ""); // 0 before the area code (long distance)
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return isBrazilian(d) ? { ok: true, phone: d } : { ok: false, reason: "invalid" };
}

/** 55 + area code (no zeros) + mobile (9 and 8 digits) or 8 digits. */
const isBrazilian = (d: string) => /^55[1-9][1-9](9\d{8}|[2-9]\d{7})$/.test(d);

/** Same mobile written with or without the ninth digit; null when there is no other form. */
function otherForm(d: string): string | null {
  // Only 6-9 after the 9: "9 3221-1111" is not the landline 3221-1111.
  if (/^55\d{2}9[6-9]\d{7}$/.test(d)) return d.slice(0, 4) + d.slice(5);
  if (/^55\d{2}[6-9]\d{7}$/.test(d)) return `${d.slice(0, 4)}9${d.slice(4)}`;
  return null;
}

/** Every way the same number may be saved in a contact. */
export function phoneVariants(phone: string): string[] {
  const forms = [phone, otherForm(phone)].filter((x): x is string => !!x);
  return forms.flatMap((f) => (isBrazilian(f) ? [f, `+${f}`, f.slice(2)] : [f, `+${f}`]));
}

/** One key per person: the shorter of the two forms. */
export function phoneKey(phone: string): string {
  const other = otherForm(phone);
  return other && other.length < phone.length ? other : phone;
}

/** Saved with "+" when not Brazilian, so it is never read as a Brazilian number later. */
export const storedPhone = (phone: string) => (isBrazilian(phone) ? phone : `+${phone}`);

// ── Reading ──────────────────────────────────────────────────────────────────

/** Excel in Brazil still saves CSV in the old Windows encoding. */
export function decodeList(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  return text.replace(/^\uFEFF/, "");
}

export interface ListRow {
  /** Line in the file, as the person sees it in a text editor. */
  line: number;
  cells: string[];
}
export interface ParsedList {
  headers: string[] | null;
  rows: ListRow[];
}

function separatorOf(text: string): string {
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? "";
  const plain = first.replace(/"[^"]*"/g, "");
  const count = (c: string) => plain.split(c).length - 1;
  return [";", "\t", ","].sort((a, b) => count(b) - count(a))[0];
}

export function parseList(input: string): ParsedList {
  const text = input.replace(/^\uFEFF/, "");
  const sep = separatorOf(text);
  const all: ListRow[] = [];
  let cells: string[] = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  const endRow = () => {
    cells.push(field.trim());
    if (cells.some(Boolean)) all.push({ line: start, cells });
    cells = [];
    field = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\n") line++;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field.trim() === "") {
      quoted = true;
      field = "";
    } else if (c === sep) {
      cells.push(field.trim());
      field = "";
    } else if (c === "\n") {
      endRow();
      start = line;
    } else if (c !== "\r") field += c;
  }
  endRow();

  // A first row that already holds a phone is data, not a header.
  const first = all[0];
  const hasHeader = !!first && !first.cells.some((x) => parseListPhone(x).ok) && all.length > 1;
  return hasHeader ? { headers: first.cells, rows: all.slice(1) } : { headers: null, rows: all };
}

// ── Columns ──────────────────────────────────────────────────────────────────

export interface ColumnMapping {
  phone: number | null;
  name: number | null;
  email: number | null;
}

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function guessMapping(list: ParsedList): ColumnMapping {
  const width = Math.max(0, ...list.rows.slice(0, 50).map((r) => r.cells.length), list.headers?.length ?? 0);
  const columns = Array.from({ length: width }, (_, i) => i);
  const find = (re: RegExp) => {
    const i = list.headers?.findIndex((h) => re.test(plain(h))) ?? -1;
    return i === -1 ? null : i;
  };
  const sample = list.rows.slice(0, 50);
  const share = (i: number, ok: (x: string) => boolean) => sample.filter((r) => ok(r.cells[i] ?? "")).length;
  const best = (ok: (x: string) => boolean, taken: Array<number | null>) => {
    const [top] = columns.filter((i) => !taken.includes(i)).map((i) => ({ i, n: share(i, ok) })).sort((a, b) => b.n - a.n);
    return top && top.n > 0 ? top.i : null;
  };

  const phone = find(/^(whats|telefone|fone|tel\b|celular|cel\b|phone|mobile|numero)/) ?? best((x) => parseListPhone(x).ok, []);
  const email = find(/^e-?mail/) ?? best((x) => EMAIL.test(x), [phone]);
  const name =
    find(/^(nome|name|cliente|contato|paciente|display)/) ??
    (list.headers ? null : best((x) => /[a-z]{2}/i.test(plain(x)) && !EMAIL.test(x), [phone, email]));
  return { phone, name, email };
}

// ── Rows ─────────────────────────────────────────────────────────────────────

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ImportRow {
  line: number;
  name: string | null;
  /** Digits with country code. */
  phone: string;
  email: string | null;
  /** Custom field slug → text. */
  fields: Record<string, string>;
}
export type RejectReason = PhoneProblem | "repeated";
export interface RejectedRow {
  line: number;
  reason: RejectReason;
  cells: string[];
}

export function prepareRows(
  list: ParsedList,
  mapping: ColumnMapping,
  fieldColumns: Record<number, string>
): { rows: ImportRow[]; rejected: RejectedRow[] } {
  const rows: ImportRow[] = [];
  const rejected: RejectedRow[] = [];
  const seen = new Set<string>();
  const cell = (r: ListRow, i: number | null) => (i === null ? "" : (r.cells[i] ?? "").trim());

  for (const r of list.rows) {
    const phone = parseListPhone(cell(r, mapping.phone));
    if (!phone.ok) {
      rejected.push({ line: r.line, reason: phone.reason, cells: r.cells });
      continue;
    }
    const key = phoneKey(phone.phone);
    if (seen.has(key)) {
      rejected.push({ line: r.line, reason: "repeated", cells: r.cells });
      continue;
    }
    seen.add(key);
    const email = cell(r, mapping.email).toLowerCase();
    const fields: Record<string, string> = {};
    for (const [i, slug] of Object.entries(fieldColumns)) {
      const value = cell(r, Number(i));
      if (value) fields[slug] = value.slice(0, 1000);
    }
    rows.push({
      line: r.line,
      name: cell(r, mapping.name).slice(0, 200) || null,
      phone: phone.phone,
      email: EMAIL.test(email) ? email : null,
      fields,
    });
  }
  return { rows, rejected };
}

/** Refused rows as a CSV for Excel: line, reason, original cells. */
export function rejectedCsv(rows: RejectedRow[], reasonText: (r: RejectReason) => string): string {
  const quote = (s: string) => {
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // never let a cell run as a formula
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return "\uFEFF" + rows.map((r) => [r.line, reasonText(r.reason), ...r.cells.map(quote)].join(";") + "\r\n").join("");
}
