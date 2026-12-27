/**
 * The builder and the engine store action nodes in two different shapes:
 *
 * - Builder (palette drop):  { type: "action", data: { actionType: "smartDelay", ... } }
 * - Engine / templates:      { type: "smartDelay", data: { ... } }
 *
 * The engine only dispatched on `node.type`, so every action node created in the
 * builder (Smart Delay, Set Custom Field, Add Tag, ...) was silently skipped at
 * runtime. The builder only opened a config panel for `type: "action"`, so nodes
 * in the engine shape showed "no panel". These helpers convert between the two
 * so both sides accept either shape.
 */

import { withOptionIds } from "./message-block";

export const ACTION_NODE_TYPES = [
  "addTag",
  "removeTag",
  "setCustomField",
  "httpRequest",
  "goToFlow",
  "humanTakeover",
  "subscribe",
  "unsubscribe",
  "abSplit",
  "smartDelay",
  "enrollSequence",
  "crmLead",
  "sendWhatsAppTemplate",
] as const;

export type ActionNodeType = (typeof ACTION_NODE_TYPES)[number];

export function isActionNodeType(type: unknown): type is ActionNodeType {
  return typeof type === "string" && (ACTION_NODE_TYPES as readonly string[]).includes(type);
}

interface NodeLike {
  type?: string;
  data?: unknown;
}

function dataOf(node: NodeLike): Record<string, unknown> {
  return node.data && typeof node.data === "object"
    ? (node.data as Record<string, unknown>)
    : {};
}

/** Builder shape → engine shape. Nodes already in engine shape are returned as-is. */
export function toEngineNode<T extends NodeLike>(node: T): T {
  if (node.type !== "action") return node;

  const data = dataOf(node);
  const actionType = data.actionType;
  if (!isActionNodeType(actionType)) return node;

  const nextData: Record<string, unknown> = { ...data };
  // executeTag reads data.action; builder tag nodes only carry actionType.
  if ((actionType === "addTag" || actionType === "removeTag") && !nextData.action) {
    nextData.action = actionType === "addTag" ? "add" : "remove";
  }

  return { ...node, type: actionType, data: nextData } as T;
}

/** Engine shape → builder shape, so the config panel opens. */
export function toEditorNode<T extends NodeLike>(node: T): T {
  // Buttons get the id that names their output, so reordering keeps connections.
  if (node.type === "sendMessage") return { ...node, data: withOptionIds(dataOf(node)) } as T;
  if (!isActionNodeType(node.type)) return node;

  const data = dataOf(node);
  return { ...node, type: "action", data: { ...data, actionType: node.type } } as T;
}

export function toEngineNodes<T extends NodeLike>(nodes: T[]): T[] {
  return nodes.map(toEngineNode);
}

export function toEditorNodes<T extends NodeLike>(nodes: T[]): T[] {
  return nodes.map(toEditorNode);
}

/**
 * Edge outputs come in two forms as well. The editor names a Condition's
 * outputs "yes"/"no" and an A/B Split's "split-0", "split-1"... (so renaming a
 * path keeps its connection); the engine, the validator and flows made outside
 * the editor use "true"/"false" and the path's name.
 */
interface EdgeLike {
  source?: unknown;
  sourceHandle?: string | null;
}

function convertEdges<E extends EdgeLike>(
  nodes: NodeLike[],
  edges: E[],
  outputsOf: (type: string | undefined, data: Record<string, unknown>) => Map<string, string>
): E[] {
  const outputs = new Map<unknown, Map<string, string>>();
  for (const node of nodes) {
    if (!node || typeof node !== "object") continue;
    const engineNode = toEngineNode(node);
    outputs.set((node as { id?: unknown }).id, outputsOf(engineNode.type, dataOf(engineNode)));
  }
  return edges.map((edge) => {
    const handle = edge?.sourceHandle;
    const converted = handle ? outputs.get(edge.source)?.get(handle) : undefined;
    return converted ? { ...edge, sourceHandle: converted } : edge;
  });
}

/** [editor name, engine name] of each output that differs between the two. */
function outputNames(type: string | undefined, data: Record<string, unknown>): Array<[string, string]> {
  if (type === "condition") return [["yes", "true"], ["no", "false"]];
  if (type === "abSplit" && Array.isArray(data.paths)) {
    return data.paths.flatMap((path, i): Array<[string, string]> => {
      const name = (path as { name?: unknown } | null)?.name;
      return typeof name === "string" && name ? [[`split-${i}`, name]] : [];
    });
  }
  return [];
}

export function toEngineEdges<E extends EdgeLike>(nodes: NodeLike[], edges: E[]): E[] {
  return convertEdges(nodes, edges, (type, data) => new Map(outputNames(type, data)));
}

export function toEditorEdges<E extends EdgeLike>(nodes: NodeLike[], edges: E[]): E[] {
  return convertEdges(
    nodes,
    edges,
    (type, data) => new Map(outputNames(type, data).map(([editor, engine]) => [engine, editor]))
  );
}
