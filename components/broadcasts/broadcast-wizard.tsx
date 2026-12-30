"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Calendar, CheckCircle2, Clock, Loader2, RefreshCw, Send } from "lucide-react";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { useFormatter, useT } from "@/lib/i18n/provider";
import { SegmentBuilder, createEmptyFilter, type SegmentFilter } from "@/components/segment-builder";
import type { Database, Json } from "@/lib/types/database";
import { hasSegmentRules, isCompleteRule } from "@/lib/broadcast-segment";
import {
  durationMinutes, formatParam, parseParam, parseTagFilter, renderTemplate, SENDS_PER_MINUTE, sentTagOf, tagFilter,
} from "@/lib/broadcast-draft";

type Broadcast = Database["public"]["Tables"]["broadcasts"]["Row"];

export interface BroadcastChannel {
  id: string;
  platform: string;
  display_name: string | null;
  username: string | null;
  is_active: boolean;
}
export interface AudienceTag {
  name: string;
  count: number;
}
export interface AudienceField {
  slug: string;
  name: string;
}

interface Template {
  id: string;
  name: string;
  language: string;
  body: string;
  header: string | null;
  paramCount: number;
  buttons?: string[];
  media?: "image" | "video" | "document" | null;
}
interface ChosenTemplate {
  templateName: string;
  templateLanguage: string;
  templateBody: string;
  params: string[];
}
interface Preview {
  problem: string | null;
  total: number;
  eligible: number;
  skippedByReason: Record<string, number>;
  withoutConsent?: number;
  confirmThreshold?: number;
  quietHours?: { start: string; end: string; timeZone: string } | null;
}
type Mode = "tags" | "advanced" | "all";

const STEPS = ["audience", "message", "check", "send"] as const;

export function channelLabel(c: BroadcastChannel) {
  const platform = c.platform === "whatsapp" ? "WhatsApp" : c.platform === "instagram" ? "Instagram" : c.platform;
  return `${platform} · ${c.display_name || c.username || c.platform}`;
}

const inputCls =
  "w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
const cardCls = "rounded-xl border border-border bg-card p-4 sm:p-5";
const secondary =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-input px-4 py-2 text-sm font-medium hover:bg-accent disabled:opacity-50";
const primary =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50";

function readTemplate(raw: Json | null): ChosenTemplate | null {
  const t = raw as Partial<ChosenTemplate> | null;
  if (!t?.templateName) return null;
  return {
    templateName: t.templateName,
    templateLanguage: t.templateLanguage ?? "",
    templateBody: t.templateBody ?? "",
    params: Array.isArray(t.params) ? t.params.map(String) : [],
  };
}

/** The advanced editor keys its rows by id; filters made elsewhere may not have them. */
function withIds(filter: unknown): SegmentFilter {
  if (!hasSegmentRules(filter)) return createEmptyFilter();
  const f = filter as SegmentFilter;
  return {
    ...f,
    groups: f.groups.map((g, i) => ({ ...g, id: g.id ?? `g${i}`, rules: g.rules.map((r, j) => ({ ...r, id: r.id ?? `g${i}r${j}` })) })),
  };
}

/** A broadcast draft in four steps: audience, message, check, send. Nothing goes out before the last one. */
export function BroadcastWizard({ broadcast, workspaceId, channels, tags, fields, onSaved, onLaunched }: {
  broadcast: Broadcast;
  workspaceId: string;
  channels: BroadcastChannel[];
  tags: AudienceTag[];
  fields: AudienceField[];
  onSaved: (b: Broadcast) => void;
  onLaunched: (b: Broadcast) => void;
}) {
  const t = useT("broadcasts");
  const w = useT("broadcasts.wizard");
  const format = useFormatter();

  const parsedTags = parseTagFilter(broadcast.segment_filter);
  const savedTags = parsedTags && [...parsedTags.include, ...parsedTags.exclude].every((n) => tags.some((g) => g.name === n)) ? parsedTags : null;
  const [step, setStep] = useState(0);
  const [channelId, setChannelId] = useState(broadcast.channel_id ?? channels[0]?.id ?? "");
  // A new draft has no filter either: "everyone" is never assumed, only kept once it was scheduled.
  const [mode, setMode] = useState<Mode>(
    savedTags ? "tags" : hasSegmentRules(broadcast.segment_filter) ? "advanced" : broadcast.status === "scheduled" ? "all" : "tags"
  );
  const [include, setInclude] = useState<string[]>(savedTags?.include ?? []);
  const [exclude, setExclude] = useState<string[]>(savedTags?.exclude ?? []);
  const [advanced, setAdvanced] = useState<SegmentFilter>(() => withIds(savedTags ? null : broadcast.segment_filter));
  const [count, setCount] = useState<{ key: string; total: number | null } | null>(null);
  const [text, setText] = useState((broadcast.message_content as { text?: string } | null)?.text ?? "");
  const [template, setTemplate] = useState<ChosenTemplate | null>(() => readTemplate(broadcast.template));
  const [templates, setTemplates] = useState<{ channelId: string; list: Template[]; error: string | null } | null>(null);
  const [reload, setReload] = useState(0);
  const [check, setCheck] = useState<{ key: string; data: Preview } | null>(null);
  const [testTarget, setTestTarget] = useState("");
  const [tagOn, setTagOn] = useState(!!sentTagOf(broadcast.message_content));
  const [tagName, setTagName] = useState(sentTagOf(broadcast.message_content) ?? w("tagDefault", { name: broadcast.name }).slice(0, 60));
  const [later, setLater] = useState(false);
  const [when, setWhen] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState<"save" | "check" | "test" | "send" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const channel = channels.find((c) => c.id === channelId) ?? null;
  const isWhatsApp = channel?.platform === "whatsapp";

  // ── Audience ──
  const filter = useMemo<unknown>(
    () => (mode === "all" ? null : mode === "tags" ? (include.length ? tagFilter(include, exclude) : { combinator: "and", groups: [] }) : advanced),
    [mode, include, exclude, advanced]
  );
  const filterKey = JSON.stringify(filter);
  const audienceSet =
    mode === "all" ||
    (mode === "tags"
      ? include.length > 0
      : hasSegmentRules(advanced) && advanced.groups.every((g) => g.rules.every(isCompleteRule)));
  useEffect(() => {
    if (!audienceSet) return;
    let stale = false;
    const id = setTimeout(async () => {
      const res = await fetch("/api/v1/broadcasts/audience", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: `{"filter":${filterKey}}`,
      }).catch(() => null);
      const total = res?.ok ? ((await res.json()) as { total: number }).total : null;
      if (!stale) setCount({ key: filterKey, total });
    }, 300);
    return () => {
      stale = true;
      clearTimeout(id);
    };
  }, [filterKey, audienceSet]);

  // ── Message ──
  useEffect(() => {
    if (!isWhatsApp) return;
    let stale = false;
    fetch(`/api/v1/whatsapp/templates?channelId=${channelId}&status=APPROVED`)
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error);
        return json.templates as Template[];
      })
      .then((list) => !stale && setTemplates({ channelId, list, error: null }))
      .catch((e) => !stale && setTemplates({ channelId, list: [], error: e instanceof Error ? e.message : "" }));
    return () => {
      stale = true;
    };
  }, [isWhatsApp, channelId, reload]);

  const loaded = templates?.channelId === channelId ? templates : null;
  const live = template ? loaded?.list.find((x) => x.name === template.templateName && x.language === template.templateLanguage) : undefined;
  const sources = useMemo(
    () => [{ slug: "first_name", name: w("firstName") }, { slug: "contact_name", name: w("fullName") }, ...fields],
    [fields, w]
  );
  const sourceName = (slug: string) => sources.find((s) => s.slug === slug)?.name ?? slug;
  const shown = (param: string) => {
    const p = parseParam(param);
    return p.source ? `[${sourceName(p.source)}]` : p.text;
  };

  function chooseTemplate(key: string) {
    const x = loaded?.list.find((l) => l.id === key);
    setTemplate(
      x
        ? {
            templateName: x.name,
            templateLanguage: x.language,
            templateBody: [x.header, x.body].filter(Boolean).join("\n"),
            params: Array.from({ length: x.paramCount }, (_, i) => template?.params[i] ?? (i === 0 ? formatParam("first_name", w("fallbackDefault")) : "")),
          }
        : null
    );
  }
  const setParam = (i: number, value: string) =>
    setTemplate((cur) => cur && { ...cur, params: cur.params.map((p, j) => (j === i ? value : p)) });

  const messageSet = isWhatsApp ? !!template && template.params.every((p) => p.trim()) : !!text.trim();

  // ── Check: valid only for exactly what is on screen ──
  const draftKey = JSON.stringify([channelId, filterKey, isWhatsApp ? template : text.trim()]);
  const preview = check?.key === draftKey ? check.data : null;
  const eligible = preview && !preview.problem ? preview.eligible : 0;
  const needsConfirm = eligible > (preview?.confirmThreshold ?? 50);
  const confirmed = !needsConfirm || Number(confirmText) === eligible;
  const reachable = !channel || !audienceSet ? 0 : !messageSet ? 1 : eligible === 0 ? 2 : 3;

  const errorText = (code: string, extra?: Record<string, unknown>) => {
    const label = t(`errors.${code}`, extra as Record<string, string | number> | undefined);
    return label.endsWith(`errors.${code}`) ? t("sendFailed") : label;
  };

  const content = { text: text.trim(), ...(tagOn && tagName.trim() ? { tagOnSent: tagName.trim() } : {}) };
  const contentKey = JSON.stringify([draftKey, content]);
  const savedKey = useRef(contentKey);

  async function save(): Promise<Broadcast> {
    const scheduled = broadcast.status === "scheduled";
    if (scheduled && savedKey.current === contentKey) return broadcast;
    const { data, error: err } = await createClient()
      .from("broadcasts")
      .update({
        channel_id: channelId || null,
        segment_filter: filter as Json,
        message_content: content as unknown as Json,
        template: (isWhatsApp ? template : null) as unknown as Json,
        // What was confirmed for that date is no longer what would go out.
        ...(scheduled ? { status: "draft" as const, scheduled_for: null } : {}),
      })
      .eq("id", broadcast.id)
      .in("status", ["draft", "scheduled"])
      .select()
      .single();
    if (err || !data) throw new Error(t("saveFailed"));
    savedKey.current = contentKey;
    onSaved(data);
    if (scheduled) setNotice(w("unscheduled"));
    return data;
  }

  async function run(kind: NonNullable<typeof busy>, work: () => Promise<void>) {
    if (busy) return;
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("sendFailed"));
    } finally {
      setBusy(null);
    }
  }

  async function runCheck() {
    await save();
    const res = await fetch(`/api/v1/broadcasts/${broadcast.id}/preview`);
    const data = (await res.json().catch(() => ({}))) as Preview & { error?: string };
    if (!res.ok) throw new Error(t("sendFailed"));
    setCheck({ key: draftKey, data });
    setConfirmText("");
    if (data.problem) throw new Error(errorText(data.problem));
  }

  const goTo = (next: number) => {
    if (next > reachable || busy) return;
    setError(null);
    setNotice(null);
    setStep(next);
    if (next === 2 && !preview) void run("check", runCheck);
    else if (next > step) void run("save", async () => void (await save()));
  };

  const sendTest = () =>
    run("test", async () => {
      await save();
      const res = await fetch(`/api/v1/broadcasts/${broadcast.id}/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: testTarget.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error([errorText(data.error), data.reason ? t(`reasons.${data.reason}`) : data.detail].filter(Boolean).join(": "));
      setNotice(t("testSent", { name: data.contact || testTarget }));
    });

  const launch = () =>
    run("send", async () => {
      const saved = await save();
      const res = await fetch(`/api/v1/broadcasts/${broadcast.id}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmCount: eligible, scheduleAt: later ? new Date(when).toISOString() : undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // The audience moved since the check: show the new numbers before asking again.
        if (data.error === "confirmation_required") {
          setCheck(null);
          setStep(2);
          throw new Error(w("audienceChanged", { count: Number(data.eligible) || 0 }));
        }
        throw new Error(errorText(data.error, data));
      }
      onLaunched(
        data.status === "scheduled"
          ? { ...saved, status: "scheduled", scheduled_for: data.scheduledFor }
          : { ...saved, status: "sending", total_recipients: data.totalRecipients }
      );
      if (data.status === "scheduled") {
        setNotice(t("scheduledFor", { date: format.date(data.scheduledFor, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }), count: data.eligible }));
      }
    });

  const minutes = durationMinutes(eligible);
  const duration = minutes >= 60 ? w("hours", { hours: Math.floor(minutes / 60), minutes: minutes % 60 }) : w("minutes", { minutes });
  const rendered = isWhatsApp
    ? template && (live ? renderTemplate(live.header, live.body, template.params.map(shown)) : { header: null, body: template.templateBody })
    : text.trim() ? { header: null, body: text.replace(/\{\{\s*(\w+)[^{}]*\}\}/g, (_, slug: string) => `[${sourceName(slug)}]`) } : null;

  const chips = (selected: string[], set: (v: string[]) => void, other: string[]) => (
    <div className="mt-2 flex flex-wrap gap-2">
      {tags.filter((g) => !other.includes(g.name)).map((g) => {
        const on = selected.includes(g.name);
        return (
          <button
            key={g.name}
            type="button"
            aria-pressed={on}
            onClick={() => set(on ? selected.filter((x) => x !== g.name) : [...selected, g.name])}
            className={cn("rounded-full border px-3 py-1.5 text-sm font-medium transition-colors", on ? "border-primary bg-primary/15" : "border-input hover:bg-accent")}
          >
            {g.name} <span className="tabular-nums text-muted-foreground">{g.count}</span>
          </button>
        );
      })}
    </div>
  );

  if (channels.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("noChannels")} <Link href="/dashboard/channels" className="font-medium text-primary hover:underline">{w("goChannels")}</Link>
      </p>
    );
  }

  return (
    <div className="mx-auto max-w-5xl">
      <nav aria-label={w("steps")} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STEPS.map((s, i) => (
          <button
            key={s}
            type="button"
            onClick={() => goTo(i)}
            disabled={i > reachable || !!busy}
            aria-current={i === step ? "step" : undefined}
            className={cn(
              "border-t-2 px-1 py-2 text-left text-sm font-semibold disabled:cursor-not-allowed",
              i <= step ? "border-primary" : "border-input",
              i === step ? "text-foreground" : "text-muted-foreground"
            )}
          >
            {i + 1}. {w(`step.${s}`)}
          </button>
        ))}
      </nav>

      {error && (
        <p role="alert" className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-4 flex items-start gap-2 rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-sm">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
          {notice}
        </p>
      )}

      <div className="mt-4 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          {step === 0 && (
            <div className={cn(cardCls, "space-y-5")}>
              <div>
                <label htmlFor="bc-channel" className="text-sm font-semibold">{t("channel")}</label>
                <select id="bc-channel" value={channelId} onChange={(e) => setChannelId(e.target.value)} className={cn(inputCls, "mt-1.5")}>
                  {channels.map((c) => <option key={c.id} value={c.id}>{channelLabel(c)}</option>)}
                </select>
                <p className="mt-1.5 text-xs text-muted-foreground">{isWhatsApp ? t("whatsappRule") : t("instagramRule")}</p>
              </div>
              <fieldset>
                <legend className="text-sm font-semibold">{w("who")}</legend>
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
                  {(["tags", "all", "advanced"] as const).map((m) => (
                    <label key={m} className="flex items-center gap-2 text-sm">
                      <input type="radio" name="bc-mode" checked={mode === m} onChange={() => setMode(m)} className="accent-[var(--color-primary)]" />
                      {w(`mode.${m}`)}
                    </label>
                  ))}
                </div>
              </fieldset>
              {mode === "tags" && (tags.length === 0 ? (
                <p className="text-sm text-muted-foreground">{w("noTags")}</p>
              ) : (
                <>
                  <div role="group" aria-labelledby="bc-inc">
                    <h3 id="bc-inc" className="text-sm font-semibold">{w("include")}</h3>
                    <p className="text-xs text-muted-foreground">{w("includeHint")}</p>
                    {chips(include, setInclude, exclude)}
                  </div>
                  <div role="group" aria-labelledby="bc-exc">
                    <h3 id="bc-exc" className="text-sm font-semibold">{w("exclude")}</h3>
                    {chips(exclude, setExclude, include)}
                  </div>
                </>
              ))}
              {mode === "advanced" && <SegmentBuilder value={advanced} onChange={setAdvanced} workspaceId={workspaceId} />}
              <p aria-live="polite" className="border-t border-border pt-4 text-sm text-muted-foreground">
                {!audienceSet ? w("pickAudience") : count?.key !== filterKey ? w("counting") : count.total === null ? w("countFailed") : (
                  <><strong className="mr-1 text-2xl tabular-nums text-foreground">{count.total}</strong>{w("inAudience", { count: count.total })}</>
                )}
              </p>
            </div>
          )}

          {step === 1 && !isWhatsApp && (
            <div className={cardCls}>
              <label htmlFor="bc-text" className="text-sm font-semibold">{t("message")}</label>
              <textarea id="bc-text" rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("messagePlaceholder")} className={cn(inputCls, "mt-1.5")} />
              <p className="mt-1.5 text-xs text-muted-foreground">{t("variablesHint")}</p>
            </div>
          )}

          {step === 1 && isWhatsApp && (
            <div className={cn(cardCls, "space-y-5")}>
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="bc-tpl" className="text-sm font-semibold">{w("template")}</label>
                  <button type="button" onClick={() => { setTemplates(null); setReload((n) => n + 1); }} aria-label={w("reload")} title={w("reload")} className="rounded p-1 text-muted-foreground hover:bg-accent">
                    <RefreshCw className={cn("h-4 w-4", !loaded && "animate-spin")} aria-hidden />
                  </button>
                </div>
                <select id="bc-tpl" value={live?.id ?? ""} disabled={!loaded} onChange={(e) => chooseTemplate(e.target.value)} className={cn(inputCls, "mt-1.5")}>
                  <option value="">{!loaded ? w("loadingTemplates") : template && !live ? `${template.templateName} (${template.templateLanguage})` : w("pickTemplate")}</option>
                  {loaded?.list.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.language})</option>)}
                </select>
                {loaded?.error != null && <p className="mt-1.5 text-xs">{w("templatesFailed")}</p>}
                <p className="mt-1.5 text-xs text-muted-foreground">
                  {loaded && !loaded.error && loaded.list.length === 0 ? w("noTemplates") : w("templateHint")}{" "}
                  <Link href="/dashboard/whatsapp-templates" className="font-medium text-primary hover:underline">{w("manageTemplates")}</Link>
                </p>
              </div>
              {template && template.params.length > 0 && (
                <fieldset className="space-y-3">
                  <legend className="text-sm font-semibold">{w("variables")}</legend>
                  {template.params.map((param, i) => {
                    const p = parseParam(param);
                    return (
                      <div key={i} className="grid items-center gap-2 sm:grid-cols-[2.5rem_minmax(0,1fr)_minmax(0,1fr)]">
                        <code className="text-xs text-muted-foreground">{`{{${i + 1}}}`}</code>
                        <select aria-label={w("variableSource", { n: i + 1 })} value={p.source} onChange={(e) => setParam(i, formatParam(e.target.value, p.text))} className={inputCls}>
                          <option value="">{w("fixedText")}</option>
                          {sources.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}
                        </select>
                        <input
                          aria-label={w(p.source ? "fallbackLabel" : "fixedLabel", { n: i + 1 })}
                          placeholder={w(p.source ? "fallback" : "fixedPlaceholder")}
                          value={p.text}
                          onChange={(e) => setParam(i, p.source ? `{{${p.source}|${e.target.value.replace(/[{}|]/g, "")}}}` : e.target.value)}
                          className={inputCls}
                        />
                      </div>
                    );
                  })}
                  <p className="text-xs text-muted-foreground">{w("variablesHint")}</p>
                </fieldset>
              )}
            </div>
          )}

          {step === 2 && (
            <>
              <div className={cardCls}>
                {busy === "check" ? (
                  <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{w("checking")}</p>
                ) : preview && !preview.problem ? (
                  <>
                    <p><strong className="text-4xl font-bold tabular-nums">{preview.eligible}</strong> <span>{w("canReceive", { total: preview.total })}</span></p>
                    <p className="mt-1 text-xs text-muted-foreground">{w("checkHint")}</p>
                    {!!preview.withoutConsent && (
                      <div className="mt-4 flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
                        <p>
                          <strong>{w("noConsent", { count: preview.withoutConsent })}</strong> {w("noConsentHint")}{" "}
                          <Link href="/dashboard/settings" className="font-medium underline">{w("noConsentAction")}</Link>
                        </p>
                      </div>
                    )}
                    {Object.keys(preview.skippedByReason).length > 0 && (
                      <>
                        <h3 className="mt-5 text-sm font-semibold">{w("leftOut")}</h3>
                        <ul className="mt-1 divide-y divide-border text-sm">
                          {Object.entries(preview.skippedByReason).sort((a, b) => b[1] - a[1]).map(([reason, n]) => (
                            <li key={reason} className="flex justify-between gap-4 py-2.5"><span>{t(`reasons.${reason}`)}</span><strong className="tabular-nums">{n}</strong></li>
                          ))}
                        </ul>
                      </>
                    )}
                  </>
                ) : (
                  <button type="button" onClick={() => run("check", runCheck)} className={secondary}>{t("checkAudience")}</button>
                )}
              </div>
              <form onSubmit={(e) => { e.preventDefault(); if (testTarget.trim()) void sendTest(); }} className={cardCls}>
                <label htmlFor="bc-test" className="text-sm font-semibold">{t("testTitle")}</label>
                <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                  <input id="bc-test" value={testTarget} onChange={(e) => setTestTarget(e.target.value)} placeholder={isWhatsApp ? t("testPlaceholderPhone") : t("testPlaceholderUser")} className={inputCls} />
                  <button type="submit" disabled={!!busy || !testTarget.trim()} className={cn(secondary, "shrink-0")}>
                    {busy === "test" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                    {t("sendTest")}
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">{isWhatsApp ? t("testHintPhone") : t("testHintUser")}</p>
              </form>
            </>
          )}

          {step === 3 && (
            <div className={cn(cardCls, "space-y-5")}>
              <fieldset>
                <legend className="text-sm font-semibold">{w("when")}</legend>
                <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2">
                  {[false, true].map((v) => (
                    <label key={String(v)} className="flex items-center gap-2 text-sm">
                      <input type="radio" name="bc-when" checked={later === v} onChange={() => setLater(v)} className="accent-[var(--color-primary)]" />
                      {w(v ? "schedule" : "now")}
                    </label>
                  ))}
                  {later && <input type="datetime-local" aria-label={w("whenLabel")} value={when} onChange={(e) => setWhen(e.target.value)} className={cn(inputCls, "w-auto")} />}
                </div>
              </fieldset>
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>
                  {w("pace", { rate: SENDS_PER_MINUTE, duration })}{" "}
                  {preview?.quietHours && t("quietHoursNote", { start: preview.quietHours.start, end: preview.quietHours.end })}
                </span>
              </p>
              <div>
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" checked={tagOn} onChange={(e) => setTagOn(e.target.checked)} className="h-4 w-4 accent-[var(--color-primary)]" />
                  {w("tagSent")}
                </label>
                {tagOn && <input aria-label={w("tagSentName")} maxLength={60} value={tagName} onChange={(e) => setTagName(e.target.value)} className={cn(inputCls, "mt-2 max-w-sm")} />}
              </div>
              {needsConfirm && (
                <div>
                  <label htmlFor="bc-confirm" className="block text-sm font-semibold">{t("confirmLabel", { count: eligible })}</label>
                  <input id="bc-confirm" inputMode="numeric" value={confirmText} onChange={(e) => setConfirmText(e.target.value.replace(/\D/g, ""))} className={cn(inputCls, "mt-1.5 max-w-40")} />
                </div>
              )}
              <button type="button" onClick={launch} disabled={!!busy || !confirmed || eligible === 0 || (later && !when)} className={primary}>
                {busy === "send" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : later ? <Calendar className="h-4 w-4" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
                {later ? w("scheduleTo", { count: eligible }) : t("sendToCount", { count: eligible })}
              </button>
            </div>
          )}

          <div className="flex justify-between gap-3">
            {step > 0 ? <button type="button" onClick={() => goTo(step - 1)} disabled={!!busy} className={secondary}>{w("back")}</button> : <span />}
            {step < 3 && (
              <button type="button" onClick={() => goTo(step + 1)} disabled={step + 1 > reachable || !!busy} className={primary}>
                {busy === "save" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                {w("next")}
              </button>
            )}
          </div>
        </div>

        <aside aria-labelledby="bc-look" className={cardCls}>
          <h2 id="bc-look" className="text-sm font-semibold">{w("preview")}</h2>
          <div className="mt-3 rounded-lg bg-muted p-3">
            {rendered ? (
              <div className="whitespace-pre-wrap break-words rounded-lg bg-accent px-3 py-2.5 text-sm">
                {rendered.header && <strong className="mb-1 block">{rendered.header}</strong>}
                {rendered.body}
              </div>
            ) : <p className="text-sm text-muted-foreground">{w("previewEmpty")}</p>}
            {isWhatsApp && rendered && live?.buttons?.map((label, i) => (
              <div key={i} className="mt-1 rounded-lg bg-card px-3 py-2 text-center text-sm font-medium text-primary">{label}</div>
            ))}
          </div>
          {isWhatsApp && live?.media && (
            <p className="mt-2 flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
              {w(`media.${live.media}`)}
            </p>
          )}
          {!audienceSet ? null : (
            <dl className="mt-4 divide-y divide-border text-sm">
              <div className="flex justify-between gap-4 py-2"><dt className="text-muted-foreground">{w("step.audience")}</dt><dd className="text-right font-medium">{mode === "tags" ? include.join(", ") : w(`mode.${mode}`)}</dd></div>
              {preview && !preview.problem && <div className="flex justify-between gap-4 py-2"><dt className="text-muted-foreground">{w("receive")}</dt><dd className="font-medium tabular-nums">{eligible}</dd></div>}
            </dl>
          )}
        </aside>
      </div>
    </div>
  );
}
