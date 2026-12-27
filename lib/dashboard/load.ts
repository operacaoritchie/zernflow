import type { SupabaseClient } from "@supabase/supabase-js";
import { labelMap } from "../mcp/flow-summary";
import {
  afterLead, between, buildFunnel, dailySeries, delta, firstStarts, groupOrigins, isRealNewContact, latestLeads, leadTimes,
  medianTimeToLead, orderedFieldSlugs, percent, periodWindow, prioritizeWaiting, savedAfterStart, windowStats,
  type ConversationRef, type DashPeriod, type DayPoint, type Delta, type FunnelStage, type OriginRow, type RankedWaiting, type WindowStats,
} from "./metrics";

type Db = SupabaseClient;
const DAY = 86_400_000;

/** How many people each "act now" group lists; the totals are always exact. */
const REACHABLE_SHOWN = 8;
const CLOSED_SHOWN = 12;
const LEADS_SHOWN = 8;

export interface WaitingItem {
  /** Flow session id: unique per row, even when one person waits in two flows. */
  sessionId: string;
  contactId: string;
  name: string | null;
  flow: string;
  stage: string | null;
  since: string;
  /** Conversation to open; null when the person has none in this workspace. */
  conversationId: string | null;
  platform: string | null;
  closesAt: string | null;
  closingSoon: boolean;
}

export interface LeadItem {
  contactId: string;
  name: string | null;
  flow: string | null;
  at: string;
}

export interface FlowFunnel {
  flowId: string;
  name: string;
  entrants: number;
  /** Median time from entering to leaving the phone, for the leads of the period; null when there are none. */
  medianMsToLead: number | null;
  stages: Array<FunnelStage & { invalidAttempts: number; invalidPeople: number }>;
}

export interface DashboardData {
  period: DashPeriod;
  from: string;
  to: string;
  results: {
    leads: { value: number; previous: number; delta: Delta };
    conversion: { rate: number | null; previousRate: number | null; leads: number; entrants: number };
    people: { value: number; previous: number; delta: Delta; importedIgnored: number };
  };
  act: {
    /** Everyone a flow is waiting for. */
    waitingTotal: number;
    /** Waiting and still inside the 24h window, the one closing first on top. */
    reachable: WaitingItem[];
    reachableTotal: number;
    /** Of the reachable ones, how many close within 6 hours. */
    closingSoon: number;
    closed: WaitingItem[];
    closedTotal: number;
    /** Distinct flows among the people waiting (one flow = no need to repeat its name). */
    flowCount: number;
    /** Every open window in the workspace, waiting or not. */
    windows: WindowStats;
  };
  /** Leads of the period and how many nobody reached on WhatsApp yet. */
  afterLead: { total: number; contacted: number; uncontacted: number };
  funnels: FlowFunnel[];
  origins: OriginRow[];
  health: {
    messagesFailed: number;
    previousMessagesFailed: number;
    invalidAttempts: number;
    invalidPeople: number;
    broadcastBlocked: number;
    broadcastFailed: number;
    blockedReasons: Array<{ reason: string; count: number }>;
    inactiveChannels: number;
    optOuts: number;
    /** Latest failed sends of the period, to open the contact. */
    recentFailures: Array<{ contactId: string; name: string | null; at: string }>;
    /** Flow with most refused answers in the period. */
    invalidFlowId: string | null;
  };
  trend: DayPoint[];
  latestLeads: LeadItem[];
  loadErrors: string[];
}

/** One query result as rows; a failed query becomes [] and is reported, never thrown. */
function rowsOf<T>(res: { data: unknown; error: { message: string } | null }, label: string, errors: string[]): T[] {
  if (res.error) {
    errors.push(`${label}: ${res.error.message}`);
    return [];
  }
  return (res.data ?? []) as T[];
}

function countOf(res: { count: number | null; error: { message: string } | null }, label: string, errors: string[]): number {
  if (res.error) {
    errors.push(`${label}: ${res.error.message}`);
    return 0;
  }
  return res.count ?? 0;
}

interface ContactRow {
  id: string;
  display_name: string | null;
  created_at: string;
  last_interaction_at: string | null;
  opt_out_at: string | null;
}
interface FieldDef {
  id: string;
  slug: string;
  name: string;
  type: string;
}
interface SessionRow {
  contact_id: string;
  flow_id: string;
  status: string;
  created_at: string;
}
interface FlowRow {
  id: string;
  name: string;
  status: string;
  nodes: unknown;
  edges: unknown;
}

export async function loadDashboard(
  supabase: SupabaseClient,
  workspaceId: string,
  period: DashPeriod,
  entryLabel: string,
  now = new Date()
): Promise<DashboardData> {
  const db: Db = supabase;
  const errors: string[] = [];
  const w = periodWindow(period, now);
  const trendDays = Math.max(7, w.days);
  const nowIso = now.toISOString();
  const since24h = new Date(now.getTime() - DAY).toISOString();
  const contactsFrom = new Date(Math.min(w.prevFrom.getTime(), now.getTime() - (trendDays + 1) * DAY)).toISOString();

  // ── Round 0: the workspace's flows. Sessions carry no workspace column, so
  // they are always asked for by flow id instead of relying on row security.
  const flows = rowsOf<FlowRow>(
    await db.from("flows").select("id, name, status, nodes, edges").eq("workspace_id", workspaceId),
    "flows",
    errors
  );
  const flowIds = flows.map((f) => f.id);
  const none = Promise.resolve({ data: [], error: null });

  // ── Round 1: everything that does not depend on something else ──────────────
  const [
    contactsRes, defsRes, sessionsRes, waitingRes, convsRes, commentsRes,
    failedNow, failedPrev, invalidRes, failuresRes, broadcastsRes, channelsRes,
  ] = await Promise.all([
    db.from("contacts").select("id, display_name, created_at, last_interaction_at, opt_out_at")
      .is("imported_at", null) // people from an uploaded list did not arrive
      .eq("workspace_id", workspaceId).gte("created_at", contactsFrom).order("created_at", { ascending: false }).limit(5000),
    db.from("custom_field_definitions").select("id, slug, name, type").eq("workspace_id", workspaceId),
    flowIds.length
      ? db.from("flow_sessions").select("contact_id, flow_id, status, created_at").in("flow_id", flowIds).gte("created_at", w.prevFrom.toISOString()).limit(10000)
      : none,
    flowIds.length
      ? db.from("flow_sessions").select("id, contact_id, flow_id, channel_id, current_node_id, updated_at")
          .in("flow_id", flowIds).eq("status", "active").eq("waiting_for_input", true).order("updated_at", { ascending: false }).limit(500)
      : none,
    db.from("conversations").select("platform, last_inbound_at").eq("workspace_id", workspaceId).gte("last_inbound_at", since24h).limit(5000),
    db.from("analytics_events").select("contact_id, metadata").eq("workspace_id", workspaceId).eq("event_type", "comment_matched")
      .gte("created_at", w.from.toISOString()).limit(5000),
    db.from("analytics_events").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("event_type", "message_failed")
      .gte("created_at", w.from.toISOString()),
    db.from("analytics_events").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("event_type", "message_failed")
      .gte("created_at", w.prevFrom.toISOString()).lt("created_at", w.prevTo.toISOString()),
    db.from("analytics_events").select("flow_id, contact_id, metadata").eq("workspace_id", workspaceId).eq("event_type", "field_invalid")
      .gte("created_at", w.from.toISOString()).limit(2000),
    db.from("analytics_events").select("contact_id, created_at").eq("workspace_id", workspaceId).eq("event_type", "message_failed")
      .gte("created_at", w.from.toISOString()).order("created_at", { ascending: false }).limit(3),
    db.from("broadcasts").select("id, skipped, failed").eq("workspace_id", workspaceId).gte("created_at", w.from.toISOString()).limit(200),
    db.from("channels").select("is_active").eq("workspace_id", workspaceId),
  ]);

  const contacts = rowsOf<ContactRow>(contactsRes, "contacts", errors);
  const defs = rowsOf<FieldDef>(defsRes, "fields", errors);
  const sessions = rowsOf<SessionRow>(sessionsRes, "sessions", errors);
  const waitingRows = rowsOf<{ id: string; contact_id: string; flow_id: string; channel_id: string | null; current_node_id: string | null; updated_at: string }>(waitingRes, "waiting", errors);
  const convs = rowsOf<{ platform: string; last_inbound_at: string | null }>(convsRes, "conversations", errors);
  const comments = rowsOf<{ contact_id: string | null; metadata: Record<string, unknown> | null }>(commentsRes, "comments", errors);
  const invalid = rowsOf<{ flow_id: string | null; contact_id: string | null; metadata: Record<string, unknown> | null }>(invalidRes, "invalid", errors);
  const failures = rowsOf<{ contact_id: string | null; created_at: string }>(failuresRes, "failures", errors)
    .filter((e): e is { contact_id: string; created_at: string } => !!e.contact_id);
  const broadcasts = rowsOf<{ id: string; skipped: number; failed: number }>(broadcastsRes, "broadcasts", errors);
  const channels = rowsOf<{ is_active: boolean }>(channelsRes, "channels", errors);

  // ── Round 2: values of phone fields (leads) and of the fields each funnel asks ─
  const phoneIds = defs.filter((d) => d.type === "phone").map((d) => d.id);
  const defBySlug = new Map(defs.map((d) => [d.slug, d]));
  const flowStages = flows.filter((f) => f.status === "published").map((f) => ({
    flow: f,
    fields: orderedFieldSlugs(f.nodes, f.edges).map((s) => defBySlug.get(s)).filter((d): d is FieldDef => !!d),
  }));
  const stageFieldIds = Array.from(new Set(flowStages.flatMap((s) => s.fields.map((d) => d.id))));
  const broadcastIds = broadcasts.map((b) => b.id);
  const flowById = new Map(flows.map((f) => [f.id, { name: f.name, labels: labelMap(f.nodes) }]));
  const waitingKnown = waitingRows.filter((r) => flowById.has(r.flow_id));
  const waitingContactIds = Array.from(new Set(waitingKnown.map((r) => r.contact_id))).slice(0, 200);

  // source null = the person gave it; phones from an uploaded list are not captured leads
  const [leadValuesRes, stageValuesRes, skipRes, waitingConvsRes] = await Promise.all([
    phoneIds.length
      ? db.from("contact_custom_fields").select("contact_id, updated_at").in("field_id", phoneIds).is("source", null).neq("value", "").limit(10000)
      : Promise.resolve({ data: [], error: null }),
    stageFieldIds.length
      ? db.from("contact_custom_fields").select("contact_id, field_id, updated_at").in("field_id", stageFieldIds).is("source", null).neq("value", "").limit(10000)
      : Promise.resolve({ data: [], error: null }),
    broadcastIds.length
      ? db.from("broadcast_recipients").select("skip_reason").in("broadcast_id", broadcastIds).not("skip_reason", "is", null).limit(5000)
      : Promise.resolve({ data: [], error: null }),
    // The conversation of each person waiting: where to click, and whether the 24h window is still open.
    waitingContactIds.length
      ? db.from("conversations").select("id, contact_id, channel_id, platform, last_inbound_at").eq("workspace_id", workspaceId).in("contact_id", waitingContactIds).limit(1000)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const waitingConvs = rowsOf<ConversationRef>(waitingConvsRes, "waiting conversations", errors);
  const leadRows = rowsOf<{ contact_id: string; updated_at: string }>(leadValuesRes, "leads", errors);
  const stageValues = rowsOf<{ contact_id: string; field_id: string; updated_at: string }>(stageValuesRes, "stage values", errors);
  const skipRows = rowsOf<{ skip_reason: string }>(skipRes, "skips", errors);

  // ── Results ──────────────────────────────────────────────────────────────────
  const leadAt = leadTimes(leadRows);
  const leadIds = new Set(leadAt.keys());
  const leadsNow = Array.from(leadAt.values()).filter((t) => between(t, w.from, w.to)).length;
  const leadsPrev = Array.from(leadAt.values()).filter((t) => between(t, w.prevFrom, w.prevTo)).length;

  const realPeople = contacts.filter(isRealNewContact);
  const peopleNow = realPeople.filter((c) => between(c.created_at, w.from, w.to)).length;
  const peoplePrev = realPeople.filter((c) => between(c.created_at, w.prevFrom, w.prevTo)).length;
  const importedIgnored = contacts.filter((c) => !isRealNewContact(c) && between(c.created_at, w.from, w.to)).length;

  const entrantsOf = (from: Date, to: Date, flowId?: string) =>
    new Set(sessions.filter((s) => (!flowId || s.flow_id === flowId) && between(s.created_at, from, to)).map((s) => s.contact_id));
  const entrantsNow = entrantsOf(w.from, w.to);
  const entrantsPrev = entrantsOf(w.prevFrom, w.prevTo);
  // Converted = left the phone at or after entering in that period. A phone
  // saved in an earlier visit does not make this visit a conversion.
  const converted = (from: Date, to: Date) => savedAfterStart(leadRows, firstStarts(sessions, from, to)).size;
  const convertedNow = converted(w.from, w.to);
  const convertedPrev = converted(w.prevFrom, w.prevTo);
  const leadAtPeriod = new Map(Array.from(leadAt.entries()).filter(([, at]) => between(at, w.from, w.to)));

  // ── Funnels ──────────────────────────────────────────────────────────────────
  const valuesByField = new Map<string, Array<{ contact_id: string; updated_at: string }>>();
  for (const v of stageValues) valuesByField.set(v.field_id, [...(valuesByField.get(v.field_id) ?? []), v]);

  const funnels: FlowFunnel[] = flowStages
    .map(({ flow, fields }) => {
      const entrants = entrantsOf(w.from, w.to, flow.id);
      const starts = firstStarts(sessions, w.from, w.to, flow.id);
      const active = new Set(
        sessions.filter((s) => s.flow_id === flow.id && s.status === "active" && between(s.created_at, w.from, w.to)).map((s) => s.contact_id)
      );
      const stages = buildFunnel({
        entrants,
        activeEntrants: active,
        entryLabel,
        // a stage is reached when its field was saved after the person entered this flow in the period
        stages: fields.map((d) => ({ label: d.name, contactsWithValue: savedAfterStart(valuesByField.get(d.id) ?? [], starts) })),
      });
      const withInvalid = stages.map((s, i) => {
        if (i === 0) return { ...s, invalidAttempts: 0, invalidPeople: 0 };
        const slug = fields[i - 1].slug;
        const mine = invalid.filter((e) => e.flow_id === flow.id && e.metadata?.fieldSlug === slug);
        return { ...s, invalidAttempts: mine.length, invalidPeople: new Set(mine.map((e) => e.contact_id).filter(Boolean)).size };
      });
      return { flowId: flow.id, name: flow.name, entrants: entrants.size, medianMsToLead: medianTimeToLead(sessions, leadAtPeriod, flow.id), stages: withInvalid };
    })
    .filter((f) => f.entrants > 0)
    .sort((a, b) => b.entrants - a.entrants)
    .slice(0, 3);

  // ── Act now ──────────────────────────────────────────────────────────────────
  const ranked = prioritizeWaiting(
    waitingKnown.map((r) => ({ sessionId: r.id, contactId: r.contact_id, channelId: r.channel_id, since: r.updated_at, flowId: r.flow_id, nodeId: r.current_node_id })),
    waitingConvs,
    now
  );
  const reachableShown = ranked.reachable.slice(0, REACHABLE_SHOWN);
  const closedShown = ranked.closed.slice(0, CLOSED_SHOWN);
  const leadList = latestLeads(leadAt, sessions, LEADS_SHOWN);

  // Names for the lists
  const known = new Map(contacts.map((c) => [c.id, c.display_name]));
  const wanted = new Set<string>([
    ...reachableShown.map((r) => r.item.contactId),
    ...closedShown.map((r) => r.item.contactId),
    ...leadList.map((l) => l.contactId),
    ...failures.map((e) => e.contact_id),
  ]);
  const missing = Array.from(wanted).filter((id) => !known.has(id)).slice(0, 80);
  // After the lead: who of the period's leads was already reached on WhatsApp
  // (has a WhatsApp conversation, or a WhatsApp template was accepted for them).
  const periodLeadIds = Array.from(leadAtPeriod.keys());
  const askedLeadIds = periodLeadIds.slice(0, 200);
  const [namesRes, waConvsRes, sentRes] = await Promise.all([
    missing.length ? db.from("contacts").select("id, display_name").eq("workspace_id", workspaceId).in("id", missing) : none,
    askedLeadIds.length
      ? db.from("conversations").select("contact_id").eq("workspace_id", workspaceId).eq("platform", "whatsapp").in("contact_id", askedLeadIds).limit(1000)
      : none,
    askedLeadIds.length
      ? db.from("send_attempts").select("contact_id").eq("workspace_id", workspaceId).eq("decision", "sent").eq("kind", "template").in("contact_id", askedLeadIds).limit(2000)
      : none,
  ]);
  for (const r of rowsOf<{ id: string; display_name: string | null }>(namesRes, "names", errors)) known.set(r.id, r.display_name);
  const idsOf = (rows: Array<{ contact_id: string | null }>) => new Set(rows.map((r) => r.contact_id).filter((id): id is string => !!id));
  const afterLeadStats = afterLead(
    periodLeadIds,
    idsOf(rowsOf<{ contact_id: string | null }>(waConvsRes, "whatsapp conversations", errors)),
    idsOf(rowsOf<{ contact_id: string | null }>(sentRes, "sends", errors))
  );

  type Ranked = RankedWaiting<{ sessionId: string; contactId: string; since: string; flowId: string; nodeId: string | null }>;
  const toItem = (r: Ranked): WaitingItem => {
    const f = flowById.get(r.item.flowId)!;
    return {
      sessionId: r.item.sessionId,
      contactId: r.item.contactId,
      name: known.get(r.item.contactId) ?? null,
      flow: f.name,
      stage: r.item.nodeId ? f.labels.get(r.item.nodeId) ?? null : null,
      since: r.item.since,
      conversationId: r.conversationId,
      platform: r.platform,
      closesAt: r.closesAt,
      closingSoon: r.closingSoon,
    };
  };

  // ── Origin, health, trend ──────────────────────────────────────────────
  const reasons = new Map<string, number>();
  for (const r of skipRows) reasons.set(r.skip_reason, (reasons.get(r.skip_reason) ?? 0) + 1);

  const trend = dailySeries(
    Array.from(leadAt.values()),
    realPeople.map((c) => c.created_at),
    now,
    trendDays
  );

  const invalidByFlow = new Map<string, number>();
  for (const e of invalid) if (e.flow_id) invalidByFlow.set(e.flow_id, (invalidByFlow.get(e.flow_id) ?? 0) + 1);
  const invalidFlowId = Array.from(invalidByFlow.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  return {
    period,
    from: w.from.toISOString(),
    to: nowIso,
    results: {
      leads: { value: leadsNow, previous: leadsPrev, delta: delta(leadsNow, leadsPrev) },
      conversion: {
        rate: percent(convertedNow, entrantsNow.size),
        previousRate: percent(convertedPrev, entrantsPrev.size),
        leads: convertedNow,
        entrants: entrantsNow.size,
      },
      people: { value: peopleNow, previous: peoplePrev, delta: delta(peopleNow, peoplePrev), importedIgnored },
    },
    act: {
      waitingTotal: waitingKnown.length,
      reachable: reachableShown.map(toItem),
      reachableTotal: ranked.reachable.length,
      closingSoon: ranked.closingSoon,
      closed: closedShown.map(toItem),
      closedTotal: ranked.closed.length,
      flowCount: new Set(waitingKnown.map((r) => r.flow_id)).size,
      windows: windowStats(convs, now),
    },
    afterLead: afterLeadStats,
    funnels,
    origins: groupOrigins(comments, leadIds),
    health: {
      messagesFailed: countOf(failedNow, "failed", errors),
      previousMessagesFailed: countOf(failedPrev, "failed prev", errors),
      invalidAttempts: invalid.length,
      invalidPeople: new Set(invalid.map((e) => e.contact_id).filter(Boolean)).size,
      broadcastBlocked: broadcasts.reduce((n, b) => n + (b.skipped ?? 0), 0),
      broadcastFailed: broadcasts.reduce((n, b) => n + (b.failed ?? 0), 0),
      blockedReasons: Array.from(reasons.entries()).map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count).slice(0, 3),
      inactiveChannels: channels.filter((c) => !c.is_active).length,
      optOuts: contacts.filter((c) => between(c.opt_out_at, w.from, w.to)).length,
      recentFailures: failures.map((e) => ({ contactId: e.contact_id, name: known.get(e.contact_id) ?? null, at: e.created_at })),
      invalidFlowId,
    },
    trend,
    latestLeads: leadList.map((l) => ({ contactId: l.contactId, name: known.get(l.contactId) ?? null, flow: l.flowId ? flowById.get(l.flowId)?.name ?? null : null, at: l.at })),
    loadErrors: errors,
  };
}
