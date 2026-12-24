import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { orderedFieldSlugs } from "@/lib/dashboard/metrics";
import { toEngineNodes } from "@/lib/flow-engine/normalize-nodes";
import type { CrmLeadNodeData } from "@/lib/flow-engine/types";
import { JobRequeueError } from "@/lib/job-errors";
import { scheduleJob } from "@/lib/scheduler";
import type { Database } from "@/lib/types/database";

/**
 * The "Lead no Zerncrm" block. The flow only queues a job; the cron sends the
 * person to the CRM, so a slow or offline CRM never holds the conversation.
 * Where the lead lands (pipeline, stage, owner) is chosen in the CRM per flow.
 */

type Db = SupabaseClient<Database>;

export const CRM_LEAD_JOB = "crm_lead";
const TIMESTAMP_HEADER = "x-zernflow-timestamp";
const SIGNATURE_HEADER = "x-zernflow-signature";
const MAX_AGE_MS = 5 * 60_000;
const SEND_TIMEOUT_MS = 8_000;
const MINUTE = 60_000;
const GIVE_UP_MS = 24 * 60 * MINUTE;
const PAGE = 100;

/** HMAC-SHA256 of `timestamp.body`: the same algorithm on both sides (flow-leads.ts in the CRM). */
export function signCrmRequest(secret: string, timestamp: string, body: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`, "utf8").digest("hex");
}

export function verifyCrmRequest(
  body: string,
  timestamp: string | null,
  signature: string | null,
  secret: string | undefined,
  now: number
): boolean {
  if (!secret || !timestamp || !signature) return false;
  if (!/^\d{13}$/.test(timestamp) || !/^[0-9a-f]{64}$/.test(signature)) return false;
  if (Math.abs(now - Number(timestamp)) > MAX_AGE_MS) return false;
  return timingSafeEqual(Buffer.from(signCrmRequest(secret, timestamp, body), "hex"), Buffer.from(signature, "hex"));
}

/** Signed read from the CRM. Returns the workspace it may see, or the status to answer with. */
export function crmReader(request: Request): { workspaceId: string } | { status: 401 | 503 } {
  const secret = process.env.ZERNCRM_WEBHOOK_SECRET;
  const workspaceId = process.env.ZERNCRM_WORKSPACE_ID;
  if (!secret || !workspaceId) return { status: 503 };
  const url = new URL(request.url);
  const ok = verifyCrmRequest(
    url.pathname + url.search,
    request.headers.get(TIMESTAMP_HEADER),
    request.headers.get(SIGNATURE_HEADER),
    secret,
    Date.now()
  );
  return ok ? { workspaceId } : { status: 401 };
}

/**
 * When to try again: wait as long as the lead has already waited, from 1 minute
 * to 1 hour. Null after 24 h; the CRM can still bring the person by importing.
 */
export function nextCrmTry(capturedAt: string, now: number): Date | null {
  const age = now - Date.parse(capturedAt);
  if (!(age < GIVE_UP_MS)) return null;
  return new Date(now + Math.min(Math.max(age, MINUTE), 60 * MINUTE));
}

export interface CrmLead {
  deliveryId: string;
  flowId: string;
  flowName: string;
  contactId: string;
  accountId: string;
  platform: string;
  /** The person's id on the channel: it is the conversation id in the CRM. */
  personId: string;
  username: string | null;
  name: string | null;
  phone: string | null;
  capturedAt: string;
}

/** What the job stores: ids and field names, never the phone or the name. */
interface CrmLeadJob {
  sessionId: string;
  nodeId: string;
  nameField: string;
  phoneField: string;
  capturedAt: string;
}

/** Called by the engine. A queue failure is logged, never thrown: the conversation goes on. */
export async function queueCrmLead(
  supabase: Db,
  { sessionId, nodeId, data }: { sessionId: string; nodeId: string; data: CrmLeadNodeData }
) {
  const now = new Date();
  const job: CrmLeadJob = {
    sessionId,
    nodeId,
    nameField: data.nameField ?? "",
    phoneField: data.phoneField ?? "",
    capturedAt: now.toISOString(),
  };
  try {
    await scheduleJob(supabase, CRM_LEAD_JOB, { ...job }, now);
  } catch (err) {
    console.error(`crmLead: could not queue session ${sessionId}:`, err);
  }
}

function must<T>(res: { data: T; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`could not read ${what}: ${res.error.message}`);
  return res.data;
}

async function loadLead(supabase: Db, job: CrmLeadJob, workspaceId: string): Promise<CrmLead | null> {
  const session = must(
    await supabase.from("flow_sessions").select("flow_id, contact_id, channel_id").eq("id", job.sessionId).maybeSingle(),
    "session"
  );
  if (!session) return null;
  const [flowRes, channelRes, contactRes, personRes, defsRes, valuesRes] = await Promise.all([
    supabase.from("flows").select("name, workspace_id").eq("id", session.flow_id).maybeSingle(),
    supabase.from("channels").select("platform, late_account_id").eq("id", session.channel_id).maybeSingle(),
    supabase.from("contacts").select("display_name").eq("id", session.contact_id).maybeSingle(),
    supabase
      .from("contact_channels")
      .select("platform_sender_id, platform_username")
      .eq("contact_id", session.contact_id)
      .eq("channel_id", session.channel_id)
      .limit(1),
    supabase.from("custom_field_definitions").select("id, slug").eq("workspace_id", workspaceId),
    supabase.from("contact_custom_fields").select("field_id, value").eq("contact_id", session.contact_id),
  ]);
  const flow = must(flowRes, "flow");
  const channel = must(channelRes, "channel");
  const contact = must(contactRes, "contact");
  const person = must(personRes, "contact channel")?.[0];
  const defs = must(defsRes, "fields") ?? [];
  const values = must(valuesRes, "field values") ?? [];
  if (!flow || flow.workspace_id !== workspaceId || !channel || !contact || !person) return null;

  const valueOf = (slug: string) => {
    const id = slug && defs.find((d) => d.slug === slug)?.id;
    return (id && values.find((v) => v.field_id === id)?.value?.trim()) || null;
  };
  return {
    deliveryId: `${job.sessionId}:${job.nodeId}`,
    flowId: session.flow_id,
    flowName: flow.name,
    contactId: session.contact_id,
    accountId: channel.late_account_id,
    platform: channel.platform,
    personId: person.platform_sender_id,
    username: person.platform_username,
    name: valueOf(job.nameField) ?? contact.display_name,
    phone: valueOf(job.phoneField) ?? (channel.platform === "whatsapp" ? person.platform_sender_id : null),
    capturedAt: job.capturedAt,
  };
}

async function sendLead(supabase: Db, job: CrmLeadJob) {
  const base = process.env.ZERNCRM_URL;
  const secret = process.env.ZERNCRM_WEBHOOK_SECRET;
  const workspaceId = process.env.ZERNCRM_WORKSPACE_ID;
  if (!base || !secret || !workspaceId) throw new Error("CRM link is not configured");

  const lead = await loadLead(supabase, job, workspaceId);
  if (!lead) return; // Session, contact or workspace is not ours to send (or was deleted).

  const body = JSON.stringify(lead);
  const timestamp = String(Date.now());
  const res = await fetch(`${base.replace(/\/+$/, "")}/api/webhooks/zernflow`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      [TIMESTAMP_HEADER]: timestamp,
      [SIGNATURE_HEADER]: signCrmRequest(secret, timestamp, body),
    },
    body,
    // A redirect would turn the POST into a GET and look like success.
    redirect: "manual",
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  if (res.status !== 200) throw new Error(`CRM answered ${res.status}`);
}

/** Cron side. Any failure goes back to the queue until 24 h have passed. */
export async function processCrmLeadJob(supabase: Db, payload: unknown) {
  const job = payload as CrmLeadJob;
  try {
    await sendLead(supabase, job);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const next = nextCrmTry(job.capturedAt, Date.now());
    if (!next) throw new Error(`lead not delivered to the CRM in 24 h: ${reason}`);
    throw new JobRequeueError(next, reason);
  }
}

interface RawNode {
  type?: string;
  data?: unknown;
}

function crmNode(nodes: unknown): RawNode | undefined {
  return toEngineNodes(Array.isArray(nodes) ? (nodes as RawNode[]) : []).find((n) => n?.type === "crmLead");
}

export async function listFlowsForCrm(supabase: Db, workspaceId: string) {
  const flows = must(
    await supabase.from("flows").select("id, name, status, nodes").eq("workspace_id", workspaceId).order("name"),
    "flows"
  );
  return (flows ?? []).map((f) => ({ id: f.id, name: f.name, status: f.status, hasBlock: !!crmNode(f.nodes) }));
}

/** Fields that hold the name and phone: the block's choice, or what the flow asks when it has no block yet. */
export function crmLeadFields(nodes: unknown, edges: unknown, types: Map<string, string>): { nameField: string; phoneField: string } | null {
  const block = crmNode(nodes)?.data as CrmLeadNodeData | undefined;
  if (block?.phoneField) return { nameField: block.nameField ?? "", phoneField: block.phoneField };
  const asked = orderedFieldSlugs(nodes, edges);
  const phoneField = asked.find((s) => types.get(s) === "phone");
  if (!phoneField) return null;
  return { nameField: asked.find((s) => s.startsWith("nome")) ?? "", phoneField };
}

/** People who left a phone in the flow, for the CRM to import. Null when the flow is not in this workspace. */
export async function listFlowContacts(
  supabase: Db,
  workspaceId: string,
  flowId: string,
  cursor: string | null,
  size = PAGE
): Promise<{ contacts: CrmLead[]; nextCursor: string | null } | null> {
  const flow = must(
    await supabase.from("flows").select("name, nodes, edges").eq("id", flowId).eq("workspace_id", workspaceId).maybeSingle(),
    "flow"
  );
  if (!flow) return null;
  const defs = must(
    await supabase.from("custom_field_definitions").select("id, slug, type").eq("workspace_id", workspaceId),
    "fields"
  ) ?? [];
  const fields = crmLeadFields(flow.nodes, flow.edges, new Map(defs.map((d) => [d.slug, d.type])));
  const phoneId = fields && defs.find((d) => d.slug === fields.phoneField)?.id;
  if (!fields || !phoneId) return { contacts: [], nextCursor: null };

  let q = supabase.from("contact_custom_fields").select("contact_id, value, updated_at").eq("field_id", phoneId).neq("value", "");
  if (cursor) q = q.gt("contact_id", cursor);
  const phones = must(await q.order("contact_id").limit(size), "phones") ?? [];
  const nextCursor = phones.length === size ? phones[phones.length - 1].contact_id : null;
  if (phones.length === 0) return { contacts: [], nextCursor };

  const ids = phones.map((p) => p.contact_id);
  const nameId = defs.find((d) => d.slug === fields.nameField)?.id;
  const [sessionsRes, contactsRes, peopleRes, channelsRes, namesRes] = await Promise.all([
    supabase.from("flow_sessions").select("contact_id, channel_id").eq("flow_id", flowId).in("contact_id", ids).order("created_at"),
    supabase.from("contacts").select("id, display_name").eq("workspace_id", workspaceId).in("id", ids),
    supabase.from("contact_channels").select("contact_id, channel_id, platform_sender_id, platform_username").in("contact_id", ids),
    supabase.from("channels").select("id, platform, late_account_id").eq("workspace_id", workspaceId),
    supabase.from("contact_custom_fields").select("contact_id, value").eq("field_id", nameId ?? phoneId).in("contact_id", ids),
  ]);
  // The latest session wins when the person went through the flow on more than one channel.
  const channelOf = new Map((must(sessionsRes, "sessions") ?? []).map((s) => [s.contact_id, s.channel_id]));
  const contactById = new Map((must(contactsRes, "contacts") ?? []).map((c) => [c.id, c]));
  const people = must(peopleRes, "contact channels") ?? [];
  const channelById = new Map((must(channelsRes, "channels") ?? []).map((c) => [c.id, c]));
  const nameOf = new Map(nameId ? (must(namesRes, "names") ?? []).map((n) => [n.contact_id, n.value.trim()]) : []);

  const contacts: CrmLead[] = [];
  for (const p of phones) {
    const channel = channelById.get(channelOf.get(p.contact_id) ?? "");
    const contact = contactById.get(p.contact_id);
    const person = people.find((x) => x.contact_id === p.contact_id && x.channel_id === channel?.id);
    if (!channel || !contact || !person) continue;
    contacts.push({
      deliveryId: `import:${flowId}:${p.contact_id}`,
      flowId,
      flowName: flow.name,
      contactId: p.contact_id,
      accountId: channel.late_account_id,
      platform: channel.platform,
      personId: person.platform_sender_id,
      username: person.platform_username,
      name: nameOf.get(p.contact_id) || contact.display_name,
      phone: p.value,
      capturedAt: p.updated_at,
    });
  }
  return { contacts, nextCursor };
}
