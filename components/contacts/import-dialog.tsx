"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Download, FileUp, X } from "lucide-react";
import { useT } from "@/lib/i18n/provider";
import {
  decodeList, guessMapping, IMPORT_CHUNK, IMPORT_MAX_BYTES, IMPORT_MAX_ROWS, parseList, prepareRows, rejectedCsv,
  type ColumnMapping, type ParsedList,
} from "@/lib/contact-import";

export interface ImportField {
  slug: string;
  name: string;
  type: string;
}

const EMPTY: ColumnMapping = { phone: null, name: null, email: null };
const ZERO = { created: 0, updated: 0, optedOut: 0, invalid: 0 };
const input =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const secondary = "inline-flex items-center gap-2 rounded-lg border border-input px-4 py-2 text-sm font-medium hover:bg-accent disabled:opacity-50";
const primary = "inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50";

/** Upload a list in two steps: read it, then say what each column is. Never sends anything. */
export function ImportDialog({ fields, tagNames, onClose, onDone }: {
  fields: ImportField[];
  tagNames: string[];
  onClose: () => void;
  /** Called when leaving after at least one contact was saved; with a tag, shows that list. */
  onDone: (tagId: string | null) => void;
}) {
  const t = useT("contacts.importList");
  const fileRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pasted, setPasted] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [list, setList] = useState<ParsedList | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>(EMPTY);
  const [fieldColumns, setFieldColumns] = useState<Record<number, string>>({});
  const [tag, setTag] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [totals, setTotals] = useState(ZERO);
  const [tagId, setTagId] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);

  const busy = progress !== null;
  const saved = totals.created + totals.updated > 0;
  const close = () => {
    if (busy) return;
    if (saved) onDone(null);
    else onClose();
  };

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  const prepared = useMemo(
    () => (list && mapping.phone !== null ? prepareRows(list, mapping, fieldColumns) : { rows: [], rejected: [] }),
    [list, mapping, fieldColumns]
  );
  const width = list ? Math.max(list.headers?.length ?? 0, ...list.rows.slice(0, 50).map((r) => r.cells.length)) : 0;

  function open(text: string, name: string | null) {
    const parsed = parseList(text);
    if (parsed.rows.length === 0) return setError(t("errors.noRows"));
    if (parsed.rows.length > IMPORT_MAX_ROWS) return setError(t("errors.tooBig", { max: IMPORT_MAX_ROWS }));
    setError(null);
    setFileName(name);
    setMapping(guessMapping(parsed));
    setFieldColumns({});
    setList(parsed);
  }

  async function pickFile(file: File | undefined) {
    if (!file) return;
    if (/\.xlsx?$/i.test(file.name)) return setError(t("errors.xlsx"));
    if (file.size > IMPORT_MAX_BYTES) return setError(t("errors.tooBig", { max: IMPORT_MAX_ROWS }));
    open(decodeList(new Uint8Array(await file.arrayBuffer())), file.name);
  }

  const roleOf = (i: number) =>
    mapping.phone === i ? "phone" : mapping.name === i ? "name" : mapping.email === i ? "email" : fieldColumns[i] ? `field:${fieldColumns[i]}` : "";

  function setRole(i: number, role: string) {
    const clean = Object.fromEntries(Object.entries(mapping).map(([k, v]) => [k, v === i ? null : v])) as unknown as ColumnMapping;
    const others = Object.fromEntries(
      Object.entries(fieldColumns).filter(([col, slug]) => Number(col) !== i && `field:${slug}` !== role)
    );
    setMapping(role === "phone" || role === "name" || role === "email" ? { ...clean, [role]: i } : clean);
    setFieldColumns(role.startsWith("field:") ? { ...others, [i]: role.slice(6) } : others);
  }

  function downloadRejected() {
    const csv = rejectedCsv(prepared.rejected, (r) => t(`reasons.${r}`));
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "linhas-recusadas.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function post(body: unknown) {
    const res = await fetch("/api/v1/contacts/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "failed");
    return data;
  }

  async function submit() {
    const rows = prepared.rows;
    setError(null);
    setProgress(0);
    let done = 0;
    const sum = { ...ZERO };
    try {
      const start = await post({
        action: "start", tagName: tag, consent, fileName, totalRows: list!.rows.length, rejected: prepared.rejected.length,
      });
      setTagId(start.tagId);
      for (let i = 0; i < rows.length; i += IMPORT_CHUNK) {
        const chunk = rows.slice(i, i + IMPORT_CHUNK);
        const r = await post({ action: "rows", importId: start.importId, rows: chunk });
        sum.created += r.created;
        sum.updated += r.updated;
        sum.optedOut += r.optedOut;
        sum.invalid += r.invalid;
        done += chunk.length;
        setTotals({ ...sum });
        setProgress(done);
      }
      setFinished(true);
    } catch (err) {
      setError(
        err instanceof Error && err.message === "forbidden" ? t("errors.forbidden") : t("errors.failed", { done, total: rows.length })
      );
    } finally {
      setProgress(null);
    }
  }

  const ready = prepared.rows.length > 0 && tag.trim() !== "" && consent && !busy;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={close}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && close()}
        className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-xl border border-border bg-card p-5 shadow-lg outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="import-title" className="text-lg font-semibold">{finished ? t("doneTitle") : t("title")}</h2>
            {!finished && <p className="mt-0.5 text-sm text-muted-foreground">{t("subtitle")}</p>}
          </div>
          <button onClick={close} disabled={busy} aria-label={t("close")} className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50">
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <p role="alert" className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
            {error}
          </p>
        )}

        {finished ? (
          <>
            <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {([["created", totals.created], ["updated", totals.updated], ["optedOut", totals.optedOut], ["left", prepared.rejected.length + totals.invalid]] as const).map(([k, n]) => (
                <div key={k} className="flex flex-col-reverse rounded-lg border border-border p-3">
                  <dt className="text-xs text-muted-foreground">{t(k)}</dt>
                  <dd className="text-2xl font-bold tabular-nums">{n}</dd>
                </div>
              ))}
            </dl>
            {totals.optedOut > 0 && <p className="mt-3 text-xs text-muted-foreground">{t("optedOutHint")}</p>}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              {prepared.rejected.length > 0 && (
                <button type="button" onClick={downloadRejected} className={secondary}>
                  <Download className="h-4 w-4" aria-hidden />
                  {t("downloadRejected")}
                </button>
              )}
              <button type="button" onClick={() => onDone(tagId)} className={primary}>
                <CheckCircle2 className="h-4 w-4" aria-hidden />
                {t("seeContacts")}
              </button>
            </div>
          </>
        ) : !list ? (
          <>
            <input ref={fileRef} type="file" accept=".csv,.txt,text/csv,text/plain" className="hidden" tabIndex={-1} aria-hidden
              onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ""; }} />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); void pickFile(e.dataTransfer.files[0]); }}
              className="mt-5 flex w-full flex-col items-center gap-1 rounded-lg border border-dashed border-input px-4 py-8 text-sm font-medium hover:bg-accent"
            >
              <FileUp className="h-5 w-5 text-muted-foreground" aria-hidden />
              {t("file")}
              <span className="text-xs font-normal text-muted-foreground">{t("fileHint", { max: IMPORT_MAX_ROWS })}</span>
            </button>
            <label htmlFor="import-paste" className="mt-4 block text-sm font-medium">{t("paste")}</label>
            <textarea id="import-paste" rows={5} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={t("pastePlaceholder")} className={`${input} mt-1.5 font-mono`} />
            <div className="mt-4 flex justify-end">
              <button type="button" disabled={!pasted.trim()} onClick={() => open(pasted, null)} className={primary}>{t("read")}</button>
            </div>
          </>
        ) : (
          <fieldset disabled={busy} className="min-w-0">
            <h3 className="mt-5 text-sm font-semibold">{t("columns")}</h3>
            <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
              {Array.from({ length: width }, (_, i) => {
                const name = list.headers?.[i] || t("column", { n: i + 1 });
                const example = list.rows.find((r) => r.cells[i])?.cells[i];
                return (
                  <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2">
                    <span className="min-w-0 flex-1 basis-40">
                      <span className="block truncate text-sm font-medium">{name}</span>
                      {example && <span className="block truncate text-xs text-muted-foreground">{t("example")}: {example}</span>}
                    </span>
                    <select aria-label={name} value={roleOf(i)} onChange={(e) => setRole(i, e.target.value)} className={`${input} sm:w-52`}>
                      <option value="">{t("ignore")}</option>
                      <option value="phone">{t("asPhone")}</option>
                      <option value="name">{t("asName")}</option>
                      <option value="email">{t("asEmail")}</option>
                      {fields.filter((f) => f.type !== "phone").map((f) => (
                        <option key={f.slug} value={`field:${f.slug}`}>{t("asField", { name: f.name })}</option>
                      ))}
                    </select>
                  </li>
                );
              })}
            </ul>

            <div aria-live="polite" className="mt-3 text-sm">
              {mapping.phone === null ? (
                <p>{t("needPhone")}</p>
              ) : (
                <>
                  <p className="font-semibold">{t("summary", { count: prepared.rows.length })}</p>
                  {prepared.rejected.length > 0 && (
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-muted-foreground">
                      {t("rejected", { count: prepared.rejected.length })}
                      <button type="button" onClick={downloadRejected} className="font-medium text-primary hover:underline">{t("downloadRejected")}</button>
                    </p>
                  )}
                </>
              )}
            </div>

            <label htmlFor="import-tag" className="mt-5 block text-sm font-medium">{t("tag")}</label>
            <input id="import-tag" list="import-tags" maxLength={60} value={tag} onChange={(e) => setTag(e.target.value)} placeholder={t("tagPlaceholder")} aria-describedby="import-tag-hint" className={`${input} mt-1.5`} />
            <datalist id="import-tags">{tagNames.map((n) => <option key={n} value={n} />)}</datalist>
            <p id="import-tag-hint" className="mt-1 text-xs text-muted-foreground">{t("tagHint")}</p>

            <label className="mt-4 flex items-start gap-2.5 text-sm">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-primary)]" />
              <span>
                {t("consent")}
                <span className="mt-0.5 block text-xs text-muted-foreground">{t("consentHint")}</span>
              </span>
            </label>

            {busy && (
              <div className="mt-4" role="status">
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${(progress! / Math.max(1, prepared.rows.length)) * 100}%` }} />
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">{t("working", { done: progress!, total: prepared.rows.length })}</p>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => { setList(null); setError(null); }} className={secondary}>{t("back")}</button>
              <button type="button" onClick={submit} disabled={!ready} className={primary}>{t("submit", { count: prepared.rows.length })}</button>
            </div>
          </fieldset>
        )}
      </div>
    </div>
  );
}
