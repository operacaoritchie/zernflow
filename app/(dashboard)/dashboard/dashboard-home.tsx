import Link from "next/link";
import {
  AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, ChevronRight, Clock, ExternalLink, MessageSquare, Minus, Percent, Phone, Plug,
  Radio, Target, TrendingDown, Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getFormatter, getT } from "@/lib/i18n/server";
import type { Formatter, Translator } from "@/lib/i18n/translator";
import { DASH_PERIODS, deltaTone, durationParts, labelStep, timeLeft, type DayPoint, type Delta } from "@/lib/dashboard/metrics";
import type { DashboardData, FlowFunnel, WaitingItem } from "@/lib/dashboard/load";
import { conversationHref } from "@/lib/inbox-link";
import { RefreshButton } from "@/components/dashboard/refresh-button";

const PERIOD_KEY = { today: "today", "7d": "d7", "30d": "d30" } as const;
const PLATFORM_LABEL: Record<string, string> = {
  instagram: "Instagram", whatsapp: "WhatsApp", facebook: "Messenger", telegram: "Telegram",
};

const card = "rounded-xl border border-border bg-card";
const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
/**
 * State colours come from the theme tokens (success, warning, destructive).
 * They are used on borders, tints and icons only: as text on a white card
 * the success and warning tones are too light to read, so the words stay in
 * the foreground colour and always say what the colour means.
 */
const tone = {
  warning: "border-l-2 border-l-warning bg-warning/10",
  destructive: "border-l-2 border-l-destructive bg-destructive/10",
};

function Section({ id, title, hint, children, className }: {
  id: string; title: string; hint?: string; children: React.ReactNode; className?: string;
}) {
  return (
    <section aria-labelledby={id} className={cn("flex flex-col", className)}>
      <h2 id={id} className="text-base font-semibold">{title}</h2>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      <div className="mt-3 flex-1">{children}</div>
    </section>
  );
}

function DeltaLine({ d, previous, t }: { d: Delta; previous: number; t: Translator }) {
  const kind = deltaTone(d, previous);
  if (kind === "none") return <p className="mt-2 text-xs text-muted-foreground">{t("delta.none")}</p>;
  const Icon = kind === "up" ? ArrowUp : kind === "down" ? ArrowDown : Minus;
  const text =
    kind === "flat" ? t("delta.flat", { previous }) : t(kind === "up" ? "delta.up" : "delta.down", { pct: Math.abs(d.pct ?? 0), previous });
  return (
    <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
      <Icon className={cn("h-3 w-3 shrink-0", kind === "up" && "text-success", kind === "down" && "text-destructive")} aria-hidden />
      {text}
    </p>
  );
}

function relative(iso: string, t: Translator, format: Formatter): string {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return t("justNow");
  if (s < 3600) return format.relative(-Math.floor(s / 60), "minute");
  if (s < 86400) return format.relative(-Math.floor(s / 3600), "hour");
  return format.relative(-Math.floor(s / 86400), "day");
}

/** One person waiting with the window open: the whole row opens their conversation. */
function ReachableRow({ w, showFlow, now, t }: { w: WaitingItem; showFlow: boolean; now: Date; t: Translator }) {
  const name = w.name ?? t("someone");
  const left = w.closesAt ? timeLeft(w.closesAt, now) : null;
  const href = w.conversationId ? conversationHref(w.conversationId) : `/dashboard/contacts/${w.contactId}`;
  return (
    <li>
      <Link
        href={href}
        aria-label={t(w.conversationId ? "act.openConversation" : "act.openContact", { name })}
        className={cn(
          "group flex h-full items-center gap-3 rounded-lg border border-border px-3 py-2.5 transition-colors hover:bg-accent",
          focusRing,
          w.closingSoon && tone.warning
        )}
      >
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{name}</p>
          <p className="truncate text-xs text-muted-foreground">{[showFlow ? w.flow : null, w.stage].filter(Boolean).join(" · ") || w.flow}</p>
        </div>
        {left && (
          <span className={cn("inline-flex shrink-0 items-center gap-1 text-xs tabular-nums", w.closingSoon ? "font-semibold" : "text-muted-foreground")}>
            <Clock className={cn("h-3.5 w-3.5", w.closingSoon && "text-warning")} aria-hidden />
            {t(left.unit === "hours" ? "act.closesInHours" : "act.closesInMinutes", { count: left.value })}
          </span>
        )}
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
      </Link>
    </li>
  );
}

function FunnelCard({ f, t, format }: { f: FlowFunnel; t: Translator; format: Formatter }) {
  const time = f.medianMsToLead === null ? null : durationParts(f.medianMsToLead);
  return (
    <div className={cn(card, "h-full p-5")}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">{f.name}</h3>
        <span className="text-xs text-muted-foreground">{t("funnel.people", { count: f.entrants })}</span>
      </div>
      {time && (
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Clock className="h-3.5 w-3.5" aria-hidden />
          {t("funnel.timeToLead", { time: t(`duration.${time.kind}`, { hours: time.hours, minutes: time.minutes }) })}
        </p>
      )}
      <ol className="mt-4 space-y-4">
        {f.stages.map((s, i) => (
          <li key={`${s.label}-${i}`} className={cn(s.biggestDrop && "-mx-2 rounded-lg px-2 py-2", s.biggestDrop && tone.warning)}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 font-medium">
                {s.label}
                {s.biggestDrop && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold">
                    <TrendingDown className="h-3.5 w-3.5 text-warning" aria-hidden />
                    {t("funnel.biggestDrop")}
                  </span>
                )}
              </span>
              <span className="shrink-0 tabular-nums">
                <strong>{format.number(s.reached)}</strong>
                {s.pctOfEntrants !== null && <span className="ml-1 text-xs text-muted-foreground">{s.pctOfEntrants}%</span>}
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" role="presentation">
              <div className="h-full rounded-full bg-primary" style={{ width: `${s.pctOfEntrants ?? 0}%` }} />
            </div>
            {(s.pctOfPrevious !== null || s.waiting > 0 || s.dropped > 0 || s.invalidAttempts > 0) && (
              <p className="mt-1.5 text-xs text-muted-foreground">
                {[
                  s.pctOfPrevious !== null ? t("funnel.ofPrevious", { pct: s.pctOfPrevious }) : null,
                  s.waiting > 0 ? t("funnel.waiting", { count: s.waiting }) : null,
                  s.dropped > 0 ? t("funnel.dropped", { count: s.dropped }) : null,
                  s.invalidAttempts > 0 ? t("funnel.invalid", { attempts: s.invalidAttempts, people: s.invalidPeople }) : null,
                ].filter(Boolean).join(" · ")}
              </p>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

const dayLabel = (day: string) => `${day.slice(8)}/${day.slice(5, 7)}`;

/** One row of bars with its own scale: the value sits on top of each bar and every day keeps its place on the baseline. */
function Bars({ values, max, barClass, showZero, className }: {
  values: number[]; max: number; barClass: string; showZero: boolean; className?: string;
}) {
  return (
    <div className={cn("flex items-end gap-1 border-b border-border", className)}>
      {values.map((v, i) => (
        <div key={i} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
          {(v > 0 || showZero) && (
            <span className={cn("mb-0.5 text-[11px] leading-none tabular-nums", v > 0 ? "font-semibold" : "text-muted-foreground")}>{v}</span>
          )}
          <div
            className={cn("w-full max-w-12 rounded-t-sm", barClass)}
            style={{ height: `calc((100% - 1rem) * ${v / max})`, minHeight: v > 0 ? 3 : 0 }}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * Leads are the main series; new people get a smaller chart with their own
 * scale, so a handful of leads is not flattened by dozens of people. The
 * numbers are also available as a table, which works by touch and keyboard.
 */
function TrendChart({ points, t }: { points: DayPoint[]; t: Translator }) {
  const maxLeads = Math.max(1, ...points.map((p) => p.leads));
  const maxPeople = Math.max(1, ...points.map((p) => p.people));
  const step = labelStep(points.length);
  const everyDay = step === 1;
  const totals = { leads: points.reduce((n, p) => n + p.leads, 0), people: points.reduce((n, p) => n + p.people, 0) };
  return (
    <div className={cn(card, "flex h-full min-h-72 flex-col p-5")}>
      <div role="img" aria-label={t("trend.aria", { ...totals, days: points.length })} className="flex flex-1 flex-col">
        <div className="flex items-baseline justify-between text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium"><span className="h-2.5 w-2.5 rounded-sm bg-primary" />{t("trend.leads")}</span>
          <span className="text-muted-foreground">{t("trend.max", { count: maxLeads })}</span>
        </div>
        <Bars values={points.map((p) => p.leads)} max={maxLeads} barClass="bg-primary" showZero={everyDay} className="mt-2 min-h-28 flex-1" />

        <div className="mt-4 flex items-baseline justify-between text-xs">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground"><span className="h-2.5 w-2.5 rounded-sm bg-muted-foreground/50" />{t("trend.people")}</span>
          <span className="text-muted-foreground">{t("trend.max", { count: maxPeople })}</span>
        </div>
        <Bars values={points.map((p) => p.people)} max={maxPeople} barClass="bg-muted-foreground/50" showZero={everyDay} className="mt-2 h-16" />

        <div className="mt-1.5 flex gap-1 text-[11px] text-muted-foreground">
          {points.map((p, i) => (
            <span key={p.day} className="min-w-0 flex-1 text-center tabular-nums">
              {(points.length - 1 - i) % step === 0 ? dayLabel(p.day) : ""}
            </span>
          ))}
        </div>
      </div>

      <details className="group mt-3 border-t border-border pt-2">
        <summary className={cn("flex cursor-pointer list-none items-center gap-1 rounded text-xs text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden", focusRing)}>
          <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" aria-hidden />
          {t("trend.table")}
        </summary>
        <div className={cn("mt-2 max-h-48 overflow-auto rounded", focusRing)} tabIndex={0}>
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th scope="col" className="py-1 font-medium">{t("trend.colDay")}</th>
                <th scope="col" className="py-1 text-right font-medium">{t("trend.leads")}</th>
                <th scope="col" className="py-1 text-right font-medium">{t("trend.people")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {[...points].reverse().map((p) => (
                <tr key={p.day}>
                  <th scope="row" className="py-1 text-left font-normal">{dayLabel(p.day)}</th>
                  <td className="py-1 text-right">{p.leads}</td>
                  <td className="py-1 text-right">{p.people}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function HealthItem({ icon: Icon, severity, text, detail, children }: {
  icon: React.ComponentType<{ className?: string }>; severity: keyof typeof tone; text: string; detail?: string; children?: React.ReactNode;
}) {
  return (
    <li className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2.5 text-sm", tone[severity])}>
      <Icon className={cn("h-4 w-4 shrink-0", severity === "destructive" ? "text-destructive" : "text-warning")} aria-hidden />
      <span className="font-medium">{text}</span>
      {detail && <span className="text-xs text-muted-foreground">{detail}</span>}
      <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">{children}</span>
    </li>
  );
}

function ActionLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-0.5 rounded text-sm font-medium text-primary hover:underline", focusRing)}>
      {children}
      <ChevronRight className="h-3.5 w-3.5" aria-hidden />
    </Link>
  );
}

export async function DashboardHome({ data }: { data: DashboardData }) {
  const t = await getT("home");
  const format = await getFormatter();
  const { results: r, act, health: h } = data;
  const now = new Date(data.to);
  const showFlow = act.flowCount > 1;
  const oneFunnel = data.funnels.length === 1;
  const hasHealthIssue =
    h.messagesFailed > 0 || h.invalidAttempts > 0 || h.broadcastBlocked + h.broadcastFailed > 0 || h.inactiveChannels > 0;

  const origin = (
    <Section id="sec-origin" title={t("sections.origin")} hint={t("origin.hint")} className="h-full">
      {data.origins.length === 0 ? (
        <p className={cn(card, "p-5 text-sm text-muted-foreground")}>{t("origin.empty")}</p>
      ) : (
        <div className={cn(card, "overflow-x-auto")}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th scope="col" className="w-full px-4 py-2.5 font-medium">{t("origin.colSource")}</th>
                <th scope="col" className="w-px whitespace-nowrap px-3 py-2.5 text-right font-medium">{t("origin.colComments")}</th>
                <th scope="col" className="w-px whitespace-nowrap px-3 py-2.5 text-right font-medium">{t("origin.colDms")}</th>
                <th scope="col" className="w-px whitespace-nowrap px-3 py-2.5 text-right font-medium">{t("origin.colLeads")}</th>
                <th scope="col" className="w-px whitespace-nowrap px-4 py-2.5 text-right font-medium">{t("origin.colRate")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {data.origins.map((o) => (
                <tr key={o.postId}>
                  <th scope="row" className="max-w-0 px-4 py-2.5 text-left font-normal">
                    <span className="block truncate font-medium" title={o.caption ?? undefined}>
                      {o.caption ?? `${o.isLive ? t("origin.live") : t("origin.post")} …${o.postId.slice(-6)}`}
                    </span>
                    <span className="flex items-center gap-2 text-xs text-muted-foreground">
                      {o.caption && <span>{o.isLive ? t("origin.live") : t("origin.post")}</span>}
                      {o.permalink && (
                        <a href={o.permalink} target="_blank" rel="noopener noreferrer" aria-label={t("origin.openPostAria")}
                          className={cn("inline-flex items-center gap-1 rounded font-medium text-primary hover:underline", focusRing)}>
                          {t("origin.openPost")}
                          <ExternalLink className="h-3 w-3" aria-hidden />
                        </a>
                      )}
                    </span>
                  </th>
                  <td className="px-3 py-2.5 text-right">{o.comments}</td>
                  <td className="px-3 py-2.5 text-right">{o.dms}</td>
                  <td className="px-3 py-2.5 text-right font-semibold">{o.leads}</td>
                  <td className="px-4 py-2.5 text-right text-muted-foreground">{o.leadPct === null ? "—" : `${o.leadPct}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-2.5 sm:px-8">
        <h1 className="text-lg font-bold sm:text-xl">{t("title")}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">
            {t("updatedAt", { time: format.time(data.to, { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) })}
          </span>
          <RefreshButton label={t("refresh")} />
          <nav aria-label={t("period.label")} className="inline-flex rounded-lg border border-border bg-card p-0.5">
            {DASH_PERIODS.map((p) => (
              <Link
                key={p}
                href={`/dashboard?period=${p}`}
                aria-current={data.period === p ? "page" : undefined}
                className={cn(
                  "rounded-md px-3 py-1 text-sm font-medium transition-colors",
                  focusRing,
                  data.period === p ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {t(`period.${PERIOD_KEY[p]}`)}
              </Link>
            ))}
          </nav>
        </div>
      </div>

      <div className="flex-1 space-y-8 overflow-auto p-4 sm:px-8 sm:py-6">
        <p className="text-sm text-muted-foreground">{t("subtitle")}</p>

        {data.loadErrors.length > 0 && (
          <p role="status" className={cn("rounded-lg px-3 py-2 text-sm", tone.warning)}>
            {t("loadWarning")}
          </p>
        )}

        {/* ── Result: one number leads, the other two support it ── */}
        <Section id="sec-result" title={t("sections.result")}>
          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr_1fr]">
            <Link href={`/dashboard/contacts?lead=${data.period}`} className={cn(card, "group block p-5 transition-colors hover:border-primary/60", focusRing)}>
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Target className="h-4 w-4" aria-hidden />
                {t("results.leads")}
              </div>
              <p className="mt-1 text-5xl font-bold tabular-nums tracking-tight">{format.number(r.leads.value)}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t("results.leadsHint")}</p>
              <DeltaLine d={r.leads.delta} previous={r.leads.previous} t={t} />
              <p className="mt-3 inline-flex items-center gap-0.5 text-sm font-medium text-primary group-hover:underline">
                {t("results.openLeads")}
                <ChevronRight className="h-3.5 w-3.5" aria-hidden />
              </p>
            </Link>
            <div className={cn(card, "p-5")}>
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Percent className="h-4 w-4" aria-hidden />
                {t("results.conversion")}
              </div>
              <p className="mt-2 text-2xl font-semibold tabular-nums">{r.conversion.rate === null ? "—" : `${r.conversion.rate}%`}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {r.conversion.entrants > 0 ? t("results.conversionHint", { leads: r.conversion.leads, entrants: r.conversion.entrants }) : t("results.conversionEmpty")}
              </p>
              {r.conversion.previousRate !== null && (
                <p className="mt-2 text-xs text-muted-foreground">{t("results.conversionPrev", { rate: r.conversion.previousRate })}</p>
              )}
            </div>
            <div className={cn(card, "p-5")}>
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Users className="h-4 w-4" aria-hidden />
                {t("results.people")}
              </div>
              <p className="mt-2 text-2xl font-semibold tabular-nums">{format.number(r.people.value)}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t("results.peopleHint")}</p>
              <DeltaLine d={r.people.delta} previous={r.people.previous} t={t} />
              {r.people.importedIgnored > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">{t("results.imported", { count: r.people.importedIgnored })}</p>
              )}
              <p className="mt-2"><ActionLink href="/dashboard/contacts">{t("results.openPeople")}</ActionLink></p>
            </div>
          </div>

          {/* After the lead: the panel used to stop at the phone number */}
          {data.afterLead.total > 0 && (
            <div className={cn("mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2.5 text-sm", data.afterLead.uncontacted > 0 ? tone.warning : "border border-border")}>
              {data.afterLead.uncontacted > 0
                ? <Phone className="h-4 w-4 shrink-0 text-warning" aria-hidden />
                : <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden />}
              <span className="font-medium">
                {data.afterLead.uncontacted > 0
                  ? t("afterLead.uncontacted", { count: data.afterLead.uncontacted, total: data.afterLead.total })
                  : t("afterLead.allContacted", { total: data.afterLead.total })}
              </span>
              <span className="text-xs text-muted-foreground">{t("afterLead.rule")}</span>
              <span className="ml-auto"><ActionLink href={`/dashboard/contacts?lead=${data.period}`}>{t("afterLead.open")}</ActionLink></span>
            </div>
          )}
        </Section>

        {/* ── Act now: one list, who can still be reached first ── */}
        <Section id="sec-act" title={t("sections.act")}>
          <div className={cn(card, "p-5")}>
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
              <div>
                <p className="flex items-baseline gap-2">
                  <span className="text-3xl font-bold tabular-nums">{format.number(act.reachableTotal)}</span>
                  <span className="text-sm font-medium">{t("act.reachable")}</span>
                </p>
                <p className="mt-1 max-w-prose text-xs text-muted-foreground">{t("act.reachableHint")}</p>
              </div>
              <div className="flex flex-col items-start gap-1.5 text-xs sm:items-end">
                {act.closingSoon > 0 && (
                  <span className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-semibold", tone.warning)}>
                    <Clock className="h-3.5 w-3.5 text-warning" aria-hidden />
                    {t("act.closingSoon", { count: act.closingSoon })}
                  </span>
                )}
                <span className="text-muted-foreground">
                  {t("act.windowsTotal", { count: act.windows.open })}
                  {Object.keys(act.windows.byPlatform).length > 0 &&
                    ` (${Object.entries(act.windows.byPlatform).map(([p, n]) => `${PLATFORM_LABEL[p] ?? p} ${n}`).join(" · ")})`}
                </span>
                <Link href="/dashboard/inbox" className={cn("inline-flex items-center gap-1.5 rounded text-sm font-medium text-primary hover:underline", focusRing)}>
                  <MessageSquare className="h-4 w-4" aria-hidden />
                  {t("act.openInbox")}
                </Link>
              </div>
            </div>

            {act.reachable.length === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">{t("act.none")}</p>
            ) : (
              <ul className="mt-4 grid gap-2 md:grid-cols-2">
                {act.reachable.map((w) => <ReachableRow key={w.sessionId} w={w} showFlow={showFlow} now={now} t={t} />)}
              </ul>
            )}
            {act.reachableTotal > act.reachable.length && (
              <p className="mt-2 text-xs text-muted-foreground">{t("act.more", { count: act.reachableTotal - act.reachable.length })}</p>
            )}

            {act.closedTotal > 0 && (
              <details className="group mt-4 border-t border-border pt-3">
                <summary className={cn("flex cursor-pointer list-none items-center gap-2 rounded text-sm text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden", focusRing)}>
                  <ChevronRight className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
                  <span>{t("act.closed", { count: act.closedTotal })}</span>
                  <span className="font-medium text-primary">{t("act.seeAll")}</span>
                </summary>
                <p className="mt-2 text-xs text-muted-foreground">{t("act.closedHint")}</p>
                <ul className="mt-2 grid gap-x-6 md:grid-cols-2">
                  {act.closed.map((w) => {
                    const name = w.name ?? t("someone");
                    return (
                      <li key={w.sessionId} className="border-t border-border">
                        <Link
                          href={`/dashboard/contacts/${w.contactId}`}
                          aria-label={t("act.openContact", { name })}
                          className={cn("flex items-center justify-between gap-3 rounded py-2 text-sm hover:text-primary", focusRing)}
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{name}</span>
                            <span className="block truncate text-xs text-muted-foreground">{[showFlow ? w.flow : null, w.stage].filter(Boolean).join(" · ") || w.flow}</span>
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground">{t("act.waitingSince", { time: relative(w.since, t, format) })}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
                {act.closedTotal > act.closed.length && (
                  <p className="mt-2 text-xs text-muted-foreground">{t("act.closedMore", { count: act.closedTotal - act.closed.length })}</p>
                )}
              </details>
            )}
          </div>
        </Section>

        {/* ── Health: one line when all is well, only the problems otherwise ── */}
        <Section id="sec-health" title={t("sections.health")}>
          {!hasHealthIssue ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
              {t("health.ok")}
              {h.optOuts > 0 && <span>· {t("health.optOuts", { count: h.optOuts })}</span>}
            </p>
          ) : (
            <ul className="space-y-2">
              {h.messagesFailed > 0 && (
                <HealthItem icon={AlertTriangle} severity="destructive" text={t("health.messagesFailed", { count: h.messagesFailed })}
                  detail={t("health.messagesFailedPrev", { previous: h.previousMessagesFailed })}>
                  {h.recentFailures.map((f) => (
                    <ActionLink key={`${f.contactId}-${f.at}`} href={`/dashboard/contacts/${f.contactId}`}>
                      {t("health.openContact", { name: f.name ?? t("someone") })}
                    </ActionLink>
                  ))}
                </HealthItem>
              )}
              {h.inactiveChannels > 0 && (
                <HealthItem icon={Plug} severity="destructive" text={t("health.channels", { count: h.inactiveChannels })}>
                  <ActionLink href="/dashboard/channels">{t("health.openChannels")}</ActionLink>
                </HealthItem>
              )}
              {h.broadcastBlocked + h.broadcastFailed > 0 && (
                <HealthItem icon={Radio} severity={h.broadcastFailed > 0 ? "destructive" : "warning"}
                  text={t("health.broadcasts", { blocked: h.broadcastBlocked, failed: h.broadcastFailed })}
                  detail={h.blockedReasons.map((x) => `${t(`reasons.${x.reason}`)}: ${x.count}`).join(" · ") || undefined}>
                  <ActionLink href="/dashboard/broadcasts">{t("health.openBroadcasts")}</ActionLink>
                </HealthItem>
              )}
              {h.invalidAttempts > 0 && (
                <HealthItem icon={Phone} severity="warning" text={t("health.invalid", { count: h.invalidAttempts, people: h.invalidPeople })}>
                  {h.invalidFlowId && <ActionLink href={`/dashboard/flows/${h.invalidFlowId}`}>{t("health.openFlow")}</ActionLink>}
                </HealthItem>
              )}
              {h.optOuts > 0 && <li className="px-3 text-xs text-muted-foreground">{t("health.optOuts", { count: h.optOuts })}</li>}
            </ul>
          )}
        </Section>

        {/* ── Funnel and origin: side by side while there is a single flow ── */}
        {oneFunnel ? (
          <div className="grid gap-8 lg:grid-cols-2">
            <Section id="sec-funnel" title={t("sections.funnel")} className="h-full">
              <FunnelCard f={data.funnels[0]} t={t} format={format} />
            </Section>
            {origin}
          </div>
        ) : (
          <>
            <Section id="sec-funnel" title={t("sections.funnel")}>
              {data.funnels.length === 0 ? (
                <p className={cn(card, "p-5 text-sm text-muted-foreground")}>{t("funnel.empty")}</p>
              ) : (
                <div className={cn("grid gap-4 lg:grid-cols-2", data.funnels.length > 2 && "xl:grid-cols-3")}>
                  {data.funnels.map((f) => <FunnelCard key={f.flowId} f={f} t={t} format={format} />)}
                </div>
              )}
            </Section>
            <div className="max-w-3xl">{origin}</div>
          </>
        )}

        {/* ── Trend and latest leads: same height ── */}
        <div className="grid gap-8 lg:grid-cols-5">
          <Section id="sec-trend" title={t("sections.trend")} hint={t("trend.hint")} className="lg:col-span-3">
            <TrendChart points={data.trend} t={t} />
          </Section>

          <Section id="sec-leads" title={t("sections.leads")} hint={t("results.leadsHint")} className="lg:col-span-2">
            <div className={cn(card, "flex h-full flex-col")}>
              {data.latestLeads.length === 0 ? (
                <p className="p-5 text-sm text-muted-foreground">{t("leads.empty")}</p>
              ) : (
                <ul className="flex-1 divide-y divide-border">
                  {data.latestLeads.map((l) => {
                    const name = l.name ?? t("someone");
                    return (
                      <li key={l.contactId}>
                        <Link
                          href={`/dashboard/contacts/${l.contactId}`}
                          aria-label={t("leads.open", { name })}
                          className={cn("flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-accent", focusRing)}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{name}</span>
                            {l.flow && <span className="block truncate text-xs text-muted-foreground">{l.flow}</span>}
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground">{relative(l.at, t, format)}</span>
                          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="border-t border-border px-4 py-2.5">
                <ActionLink href="/dashboard/contacts?lead=all">{t("leads.seeAll")}</ActionLink>
              </div>
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
