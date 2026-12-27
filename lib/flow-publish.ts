import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/types/database";
import { BUILDER_TRIGGER_TYPES, buildDesiredTriggers } from "@/lib/flow-triggers";

type Flow = Database["public"]["Tables"]["flows"]["Row"];

export const FLOW_MOVED_ON =
  "The flow changed since you read it (someone edited it, or it was published). Run flow_get again and redo the edit on top of the current version.";

/** Compares graphs the way the database stores them, where key order does not count. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v
  );
}

/**
 * Puts a flow on air, optionally with a new graph: next version, snapshot in
 * the history and trigger rows. Everything happens in the same flow, so its
 * statistics and history stay together and people mid-conversation go on.
 */
export async function publishFlow(
  db: SupabaseClient<Database>,
  flow: Flow,
  { graph, userId }: { graph?: { nodes: unknown[]; edges: unknown[] }; userId: string | null }
) {
  const nodes = (graph?.nodes ?? flow.nodes) as Json;
  const edges = (graph?.edges ?? flow.edges) as Json;
  const snapshot = async (version: number, n: Json, e: Json) => {
    const { error } = await db
      .from("flow_versions")
      .insert({ flow_id: flow.id, version, nodes: n, edges: e, viewport: flow.viewport, name: flow.name, published_by: userId });
    if (error) throw new Error(`Could not save version ${version} in the history: ${error.message}`);
  };

  // The history must hold what is about to be replaced. Saving a live flow in
  // the editor changes it without a new version, so it may not be there yet.
  let previous = flow.version;
  if (graph) {
    const { data: saved, error } = await db.from("flow_versions").select("version, nodes, edges").eq("flow_id", flow.id);
    if (error) throw new Error(error.message);
    const versions = saved ?? [];
    const current = versions.find((v) => v.version === flow.version);
    if (!current || canonical([current.nodes, current.edges]) !== canonical([flow.nodes, flow.edges])) {
      previous = Math.max(flow.version, ...versions.map((v) => v.version + 1));
      await snapshot(previous, flow.nodes, flow.edges);
    }
  }

  const wasLive = flow.status === "published";
  const version = previous + 1;
  const now = new Date().toISOString();
  // The timestamp is part of the filter: an edit made meanwhile is not overwritten.
  const { data: updated, error } = await db
    .from("flows")
    .update({ nodes, edges, status: "published", version, published_at: now, updated_at: now })
    .eq("id", flow.id)
    .eq("workspace_id", flow.workspace_id)
    .eq("updated_at", flow.updated_at)
    .select("*");
  if (error) throw new Error(error.message);
  if (!updated?.length) throw new Error(FLOW_MOVED_ON);

  // The flow is already on air from here on: problems are reported, not thrown.
  const warnings: string[] = [];
  await snapshot(version, nodes, edges).catch((e: Error) => warnings.push(e.message));
  warnings.push(...(await syncTriggers(db, flow.id, nodes, wasLive)));
  return { flow: updated[0], version, previousVersion: previous, warnings };
}

/**
 * Makes the trigger rows match the trigger blocks. The matcher reads the rows,
 * not the graph. Channel rows without config.builderManaged belong to the
 * Growth tab and stay as they are.
 */
async function syncTriggers(db: SupabaseClient<Database>, flowId: string, nodes: Json, wasLive: boolean): Promise<string[]> {
  const { data, error } = await db.from("triggers").select("id, type, channel_id, config").eq("flow_id", flowId);
  if (error) return [`Triggers were not updated: ${error.message}`];
  const old = (data ?? [])
    .filter((t) => (BUILDER_TRIGGER_TYPES as readonly string[]).includes(t.type))
    .filter((t) => t.channel_id === null || (t.config as { builderManaged?: unknown } | null)?.builderManaged === true)
    .map((t) => t.id);

  // New rows go in before the old ones leave, so the flow never stops answering.
  const wanted = buildDesiredTriggers(Array.isArray(nodes) ? (nodes as Array<Record<string, unknown>>) : [], flowId);
  if (wanted.length > 0) {
    const { error: insertError } = await db.from("triggers").insert(wanted);
    if (insertError) return [`Triggers were not updated: ${insertError.message}`];
  }
  const warnings: string[] = [];
  if (old.length > 0) {
    const { error: deleteError } = await db.from("triggers").delete().in("id", old);
    if (deleteError) warnings.push(`Old triggers were not removed: ${deleteError.message}`);
  }
  // Taking a flow off air turns every trigger off, so coming back turns them on.
  // On a flow already on air, a rule that is off was turned off on purpose.
  if (!wasLive) {
    const { error: activateError } = await db.from("triggers").update({ is_active: true }).eq("flow_id", flowId);
    if (activateError) warnings.push(`Triggers were not turned on: ${activateError.message}`);
  }
  return warnings;
}
