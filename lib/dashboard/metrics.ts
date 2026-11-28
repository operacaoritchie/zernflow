import { startOfBrazilDay } from "../mcp/period";

/**
 * Pure rules behind the Início panel: periods, what counts as a real new
 * person, funnel stages, origins and the 24h window. No database access here,
 * so every rule is unit-tested.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const BR_OFFSET_MS = -3 * HOUR;

// ── Period ───────────────────────────────────────────────────────────────────

export const DASH_PERIODS = ["today", "7d", "30d"] as const;
export type DashPeriod = (typeof DASH_PERIODS)[number];

export function parsePeriod(value: unknown): DashPeriod {
  const v = Array.isArray(value) ? value[0] : value;
  return (DASH_PERIODS as readonly string[]).includes(v as string) ? (v as DashPeriod) : "7d";
}

export interface PeriodWindow {
  from: Date;
  to: Date;
  prevFrom: Date;
  prevTo: Date;
  days: number;
}

/** Brazilian calendar days. The previous period has the same length and ends where this one starts. */
export function periodWindow(period: DashPeriod, now: Date): PeriodWindow {
  const days = period === "today" ? 1 : period === "7d" ? 7 : 30;
  const from = new Date(startOfBrazilDay(now).getTime() - (days - 1) * DAY);
  const length = now.getTime() - from.getTime();
  return { from, to: now, prevFrom: new Date(from.getTime() - length), prevTo: from, days };
}

/** [from, to) */
export function between(iso: string | null | undefined, from: Date, to: Date): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return t >= from.getTime() && t < to.getTime();
}

export function dayKey(iso: string): string {
  return new Date(new Date(iso).getTime() + BR_OFFSET_MS).toISOString().slice(0, 10);
}

// ── People and leads ─────────────────────────────────────────────────────────

/**
 * Contacts synced from old conversations are created "now" but their last
 * interaction is in the past. Someone who really just arrived interacted at
 * (or after) the moment they were created.
 */
export function isRealNewContact(c: { created_at: string; last_interaction_at: string | null }): boolean {
  if (!c.last_interaction_at) return true;
  return new Date(c.last_interaction_at).getTime() >= new Date(c.created_at).getTime() - MIN;
}

/** Earliest time each contact had a phone saved: when they became a lead. */
export function leadTimes(rows: Array<{ contact_id: string; updated_at: string }>): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) {
    const cur = out.get(r.contact_id);
    if (!cur || r.updated_at < cur) out.set(r.contact_id, r.updated_at);
  }
  return out;
}

/** Lead filter of the Contacts list: every lead, or the leads of one panel period. */
export type LeadFilter = "all" | DashPeriod;

export function parseLeadFilter(value: unknown): LeadFilter | null {
  const v = Array.isArray(value) ? value[0] : value;
  if (v === "all") return "all";
  return (DASH_PERIODS as readonly string[]).includes(v as string) ? (v as DashPeriod) : null;
}

/**
 * Contacts that became a lead in the filter's window (same window as the
 * panel), newest first. `ids` is capped so it fits a query; `total` is not.
 */
export function leadIdsIn(leadAt: Map<string, string>, filter: LeadFilter, now: Date, cap = 200): { ids: string[]; total: number } {
  const w = filter === "all" ? null : periodWindow(filter, now);
  const hit = Array.from(leadAt.entries())
    .filter(([, at]) => !w || between(at, w.from, w.to))
    .sort((a, b) => new Date(b[1]).getTime() - new Date(a[1]).getTime())
    .map(([id]) => id);
  return { ids: hit.slice(0, cap), total: hit.length };
}

export interface Delta {
  pct: number | null;
  direction: "up" | "down" | "flat";
}

export function delta(current: number, previous: number): Delta {
  if (current === previous) return { pct: previous === 0 ? null : 0, direction: "flat" };
  if (previous === 0) return { pct: null, direction: "up" };
  return { pct: Math.round(((current - previous) / previous) * 100), direction: current > previous ? "up" : "down" };
}

/**
 * How a comparison should read. With nothing in the previous period there is
 * no base: "from 0 to 4" is not a rise worth a green arrow, it is just new data.
 */
export function deltaTone(d: Delta, previous: number): "up" | "down" | "flat" | "none" {
  return previous === 0 ? "none" : d.direction;
}

export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

// ── Series ───────────────────────────────────────────────────────────────────

export interface DayPoint {
  day: string;
  leads: number;
  people: number;
}

/** The last `days` Brazilian days ending today, with the count of each series per day. */
export function dailySeries(leadIso: string[], peopleIso: string[], now: Date, days: number): DayPoint[] {
  const today = startOfBrazilDay(now).getTime();
  const points: DayPoint[] = [];
  const index = new Map<string, DayPoint>();
  for (let i = days - 1; i >= 0; i--) {
    const day = dayKey(new Date(today - i * DAY).toISOString());
    const p = { day, leads: 0, people: 0 };
    points.push(p);
    index.set(day, p);
  }
  for (const iso of leadIso) {
    const p = index.get(dayKey(iso));
    if (p) p.leads++;
  }
  for (const iso of peopleIso) {
    const p = index.get(dayKey(iso));
    if (p) p.people++;
  }
  return points;
}

/** Every how many days the trend chart writes a date: each day in a week, about six labels in longer ranges. */
export function labelStep(days: number): number {
  return days <= 7 ? 1 : Math.ceil(days / 7);
}

// ── Funnel ───────────────────────────────────────────────────────────────────

export interface FunnelStage {
  label: string;
  reached: number;
  /** Share of the people who entered, null when nobody entered. */
  pctOfEntrants: number | null;
  /** Share of the people who reached the stage before; null for the entry. */
  pctOfPrevious: number | null;
  /** True for the one step that loses most people. */
  biggestDrop: boolean;
  /** Still in the flow and waiting at this stage. */
  waiting: number;
  /** Left after this stage without going on and without waiting. */
  dropped: number;
}

/**
 * Stage 0 is "entered the flow"; every other stage is a field the flow asks
 * for, reached when the person has a value saved for it.
 */
export function buildFunnel(input: {
  entrants: Set<string>;
  activeEntrants: Set<string>;
  stages: Array<{ label: string; contactsWithValue: Set<string> }>;
  entryLabel: string;
}): FunnelStage[] {
  const { entrants, activeEntrants, stages, entryLabel } = input;
  const reachedSets: Array<Set<string>> = [entrants];
  for (const s of stages) reachedSets.push(new Set([...s.contactsWithValue].filter((id) => entrants.has(id))));

  const lastStage = (id: string) => {
    let last = 0;
    for (let i = 1; i < reachedSets.length; i++) if (reachedSets[i].has(id)) last = i;
    return last;
  };
  const waiting = new Array<number>(reachedSets.length).fill(0);
  for (const id of activeEntrants) if (entrants.has(id)) waiting[lastStage(id)]++;

  // The step that loses most people (the first one on a tie); none when nobody is lost.
  let worst = -1;
  let worstLoss = 0;
  for (let i = 1; i < reachedSets.length; i++) {
    const loss = reachedSets[i - 1].size - reachedSets[i].size;
    if (loss > worstLoss) {
      worstLoss = loss;
      worst = i;
    }
  }

  const labels = [entryLabel, ...stages.map((s) => s.label)];
  return reachedSets.map((set, i) => {
    const next = reachedSets[i + 1];
    return {
      label: labels[i],
      reached: set.size,
      pctOfEntrants: percent(set.size, entrants.size),
      pctOfPrevious: i === 0 ? null : percent(set.size, reachedSets[i - 1].size),
      biggestDrop: i === worst,
      waiting: waiting[i],
      dropped: next ? Math.max(0, set.size - next.size - waiting[i]) : 0,
    };
  });
}

// ── Saved after entering ─────────────────────────────────────────────────────

type SessionRef = { contact_id: string; flow_id: string; created_at: string };

/** When each person first entered a flow inside [from, to); one flow only when `flowId` is given. */
export function firstStarts(sessions: SessionRef[], from: Date, to: Date, flowId?: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of sessions) {
    if (flowId && s.flow_id !== flowId) continue;
    if (!between(s.created_at, from, to)) continue;
    const cur = out.get(s.contact_id);
    if (!cur || new Date(s.created_at).getTime() < new Date(cur).getTime()) out.set(s.contact_id, s.created_at);
  }
  return out;
}

/**
 * People whose value was saved at or after they entered. Someone who already
 * had the field from an earlier visit did not reach the stage this time.
 */
export function savedAfterStart(values: Array<{ contact_id: string; updated_at: string }>, starts: Map<string, string>): Set<string> {
  const out = new Set<string>();
  for (const v of values) {
    const start = starts.get(v.contact_id);
    if (start && new Date(v.updated_at).getTime() >= new Date(start).getTime()) out.add(v.contact_id);
  }
  return out;
}

// ── Time to lead, and what happens after ─────────────────────────────────────

/**
 * Median time between entering a flow and leaving the phone, for the leads
 * given. The session counted is the last one started before the phone was saved.
 */
export function medianTimeToLead(sessions: SessionRef[], leadAt: Map<string, string>, flowId: string): number | null {
  const time = (iso: string) => new Date(iso).getTime();
  const waits: number[] = [];
  for (const [contactId, at] of leadAt) {
    const starts = sessions.filter((s) => s.flow_id === flowId && s.contact_id === contactId && time(s.created_at) <= time(at)).map((s) => time(s.created_at));
    if (starts.length) waits.push(time(at) - Math.max(...starts));
  }
  if (waits.length === 0) return null;
  waits.sort((a, b) => a - b);
  const mid = Math.floor(waits.length / 2);
  return waits.length % 2 ? waits[mid] : Math.round((waits[mid - 1] + waits[mid]) / 2);
}

export function durationParts(ms: number): { kind: "under" | "minutes" | "hours"; hours: number; minutes: number } {
  const total = Math.round(ms / MIN);
  if (ms < MIN) return { kind: "under", hours: 0, minutes: 0 };
  if (total < 60) return { kind: "minutes", hours: 0, minutes: total };
  return { kind: "hours", hours: Math.floor(total / 60), minutes: total % 60 };
}

/**
 * Leads someone already reached on WhatsApp: they have a WhatsApp conversation
 * or a WhatsApp template was accepted for them. The rest still wait for contact.
 */
export function afterLead(leadIds: string[], whatsappContacts: Set<string>, sentContacts: Set<string>): { total: number; contacted: number; uncontacted: number } {
  const contacted = leadIds.filter((id) => whatsappContacts.has(id) || sentContacts.has(id)).length;
  return { total: leadIds.length, contacted, uncontacted: leadIds.length - contacted };
}

// ── Origin (posts and lives) ─────────────────────────────────────────────────

export interface OriginRow {
  postId: string;
  isLive: boolean;
  comments: number;
  dms: number;
  leads: number;
  /** Distinct people who commented. */
  people: number;
  /** Share of those people who became a lead; null when nobody is identified. */
  leadPct: number | null;
  /** Start of the post text and its public link, when the event saved them. */
  caption: string | null;
  permalink: string | null;
}

const CAPTION_MAX = 80;

/**
 * What to keep from the post a comment was made on, to name the origin later.
 * The caption is cut short and the link is kept only when it is a real web
 * address (it ends up in an href).
 */
export function originMetadata(
  post: { content?: string | null; permalink?: string | null } | null | undefined
): { caption?: string; permalink?: string } {
  const out: { caption?: string; permalink?: string } = {};
  const text = (post?.content ?? "").replace(/\s+/g, " ").trim();
  if (text) out.caption = text.length > CAPTION_MAX ? `${text.slice(0, CAPTION_MAX - 1)}…` : text;
  const link = (post?.permalink ?? "").trim();
  if (/^https:\/\/[^\s]+$/i.test(link) && link.length <= 500) out.permalink = link;
  return out;
}

export function groupOrigins(
  events: Array<{ contact_id: string | null; metadata: Record<string, unknown> | null }>,
  leadIds: Set<string>,
  limit = 5
): OriginRow[] {
  type Acc = Omit<OriginRow, "people" | "leadPct"> & { who: Set<string> };
  const by = new Map<string, Acc>();
  for (const e of events) {
    const postId = typeof e.metadata?.postId === "string" ? e.metadata.postId : null;
    if (!postId) continue;
    const row = by.get(postId) ?? { postId, isLive: false, comments: 0, dms: 0, leads: 0, caption: null, permalink: null, who: new Set<string>() };
    row.comments++;
    if (e.metadata?.dmSent === true) row.dms++;
    if (e.metadata?.isLive === true) row.isLive = true;
    if (!row.caption && typeof e.metadata?.caption === "string" && e.metadata.caption) row.caption = e.metadata.caption;
    if (!row.permalink && typeof e.metadata?.permalink === "string" && /^https:\/\//i.test(e.metadata.permalink)) row.permalink = e.metadata.permalink;
    if (e.contact_id && !row.who.has(e.contact_id)) {
      row.who.add(e.contact_id);
      if (leadIds.has(e.contact_id)) row.leads++;
    }
    by.set(postId, row);
  }
  return Array.from(by.values())
    .map(({ who, ...r }) => ({
      postId: r.postId, isLive: r.isLive, comments: r.comments, dms: r.dms, leads: r.leads,
      people: who.size, leadPct: percent(r.leads, who.size), caption: r.caption, permalink: r.permalink,
    }))
    .sort((a, b) => b.leads - a.leads || b.comments - a.comments)
    .slice(0, limit);
}

// ── 24h window (Instagram, WhatsApp, Messenger) ──────────────────────────────

export interface WindowStats {
  open: number;
  closingSoon: number;
  byPlatform: Record<string, number>;
}

export function windowStats(
  conversations: Array<{ platform: string; last_inbound_at: string | null }>,
  now: Date,
  closingWithinHours = 6
): WindowStats {
  const openAfter = now.getTime() - DAY;
  const closingBefore = now.getTime() - (24 - closingWithinHours) * HOUR;
  const out: WindowStats = { open: 0, closingSoon: 0, byPlatform: {} };
  for (const c of conversations) {
    if (!c.last_inbound_at) continue;
    const t = new Date(c.last_inbound_at).getTime();
    if (t <= openAfter) continue;
    out.open++;
    out.byPlatform[c.platform] = (out.byPlatform[c.platform] ?? 0) + 1;
    if (t <= closingBefore) out.closingSoon++;
  }
  return out;
}

// ── Act now: who is waiting and can still be reached ─────────────────────────

export interface WaitingSession {
  sessionId: string;
  contactId: string;
  channelId?: string | null;
  /** When the flow started waiting for this person. */
  since: string;
}

export interface ConversationRef {
  id: string;
  contact_id: string;
  channel_id?: string | null;
  platform: string;
  last_inbound_at: string | null;
}

export interface RankedWaiting<T> {
  item: T;
  conversationId: string | null;
  platform: string | null;
  /** When the 24h window closes; null when it is closed or unknown. */
  closesAt: string | null;
  closingSoon: boolean;
}

/**
 * Splits the people a flow is waiting for into those who can still get a free
 * message (24h since they last wrote) and those who cannot. Reachable people
 * come ordered by whose window closes first; the rest by who waited least.
 * A person without a conversation, or whose last message is unknown, counts as
 * not reachable: the panel should not promise an action that may be refused.
 */
export function prioritizeWaiting<T extends WaitingSession>(
  sessions: T[],
  conversations: ConversationRef[],
  now: Date,
  closingWithinHours = 6
): { reachable: RankedWaiting<T>[]; closed: RankedWaiting<T>[]; closingSoon: number } {
  const byContact = new Map<string, ConversationRef[]>();
  for (const c of conversations) byContact.set(c.contact_id, [...(byContact.get(c.contact_id) ?? []), c]);
  const newest = (list: ConversationRef[]) =>
    [...list].sort((a, b) => (b.last_inbound_at ?? "").localeCompare(a.last_inbound_at ?? ""))[0] ?? null;

  const reachable: RankedWaiting<T>[] = [];
  const closed: RankedWaiting<T>[] = [];
  for (const item of sessions) {
    const mine = byContact.get(item.contactId) ?? [];
    const sameChannel = mine.filter((c) => item.channelId && c.channel_id === item.channelId);
    const conv = newest(sameChannel.length ? sameChannel : mine);
    const last = conv?.last_inbound_at ? new Date(conv.last_inbound_at).getTime() : NaN;
    const msLeft = last + DAY - now.getTime();
    const base = { item, conversationId: conv?.id ?? null, platform: conv?.platform ?? null };
    if (Number.isFinite(msLeft) && msLeft > 0) {
      reachable.push({ ...base, closesAt: new Date(last + DAY).toISOString(), closingSoon: msLeft <= closingWithinHours * HOUR });
    } else {
      closed.push({ ...base, closesAt: null, closingSoon: false });
    }
  }
  reachable.sort((a, b) => a.closesAt!.localeCompare(b.closesAt!));
  closed.sort((a, b) => new Date(b.item.since).getTime() - new Date(a.item.since).getTime());
  return { reachable, closed, closingSoon: reachable.filter((r) => r.closingSoon).length };
}

/** Time until a window closes, as people say it: "3h", or minutes in the last hour. */
export function timeLeft(closesAt: string, now: Date): { unit: "hours" | "minutes"; value: number } {
  const ms = new Date(closesAt).getTime() - now.getTime();
  if (ms <= 0) return { unit: "minutes", value: 0 };
  if (ms < HOUR) return { unit: "minutes", value: Math.max(1, Math.floor(ms / MIN)) };
  return { unit: "hours", value: Math.floor(ms / HOUR) };
}

// ── Latest leads ─────────────────────────────────────────────────────────────

export interface LatestLead {
  contactId: string;
  at: string;
  /** Flow the person was in when the phone was saved; null when unknown. */
  flowId: string | null;
}

export function latestLeads(
  leadAt: Map<string, string>,
  sessions: Array<{ contact_id: string; flow_id: string; created_at: string }>,
  limit = 8
): LatestLead[] {
  const time = (iso: string) => new Date(iso).getTime();
  return Array.from(leadAt.entries())
    .sort((a, b) => time(b[1]) - time(a[1]))
    .slice(0, limit)
    .map(([contactId, at]) => {
      const before = sessions
        .filter((s) => s.contact_id === contactId && time(s.created_at) <= time(at))
        .sort((a, b) => time(b.created_at) - time(a.created_at))[0];
      return { contactId, at, flowId: before?.flow_id ?? null };
    });
}

// ── Flow stages ──────────────────────────────────────────────────────────────

interface RawNode {
  id: string;
  type?: string;
  data?: Record<string, unknown> | null;
}
interface RawEdge {
  source: string;
  target: string;
}

function nodeKind(n: RawNode): string {
  const d = n.data ?? {};
  return n.type === "action" && typeof d.actionType === "string" ? d.actionType : n.type ?? "";
}

/**
 * Slugs of the fields a flow asks for ("setCustomField" nodes), in the order a
 * person meets them: breadth-first from the trigger along the edges. Each slug once.
 */
export function orderedFieldSlugs(nodes: unknown, edges: unknown): string[] {
  const ns = Array.isArray(nodes) ? (nodes as RawNode[]) : [];
  const es = Array.isArray(edges) ? (edges as RawEdge[]) : [];
  const byId = new Map(ns.map((n) => [n.id, n]));
  const next = new Map<string, string[]>();
  for (const e of es) next.set(e.source, [...(next.get(e.source) ?? []), e.target]);

  const queue = ns.filter((n) => nodeKind(n) === "trigger").map((n) => n.id);
  const seen = new Set<string>(queue);
  const slugs: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    const n = byId.get(id);
    if (n && nodeKind(n) === "setCustomField") {
      const slug = n.data?.fieldSlug;
      if (typeof slug === "string" && slug && !slugs.includes(slug)) slugs.push(slug);
    }
    for (const t of next.get(id) ?? []) {
      if (!seen.has(t)) {
        seen.add(t);
        queue.push(t);
      }
    }
  }
  return slugs;
}
