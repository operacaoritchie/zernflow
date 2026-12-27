/**
 * Lays a flow out from left to right: each step in the column after the one
 * before it, the main path on one line, other outputs below. Blocks connect at
 * the height of their header, so blocks on one line are aligned by the top.
 */

import { optionsOf, questionOf, type MessageBlock } from "./flow-engine/message-block";

interface LayoutNode {
  id: string;
  type?: string;
  data?: unknown;
  position: { x: number; y: number };
  measured?: { height?: number };
}

interface LayoutEdge {
  source: string;
  target: string;
  sourceHandle?: string | null;
}

const COLUMN = 340; // widest block (256) plus room for the connection
const MIN_HEIGHT = 130;
/** Lines of each text a message block shows; the rest is cut. */
export const PREVIEW_LINES = 12;
const GAP = 40;

/**
 * The plain output and "yes" lead; an exception (invalid, no reply) or "no"
 * comes after. A message block lists its buttons first and the next step last,
 * in the order they are drawn, so connections do not cross.
 */
function outputRank(handle: string | null | undefined, type: string | undefined): number {
  if (type === "sendMessage") return !handle ? 2 : handle === "timeout" ? 1 : 0;
  if (!handle || handle === "yes" || handle === "true") return 0;
  const split = /^split-(\d+)$/.exec(handle);
  return split ? Number(split[1]) : 1;
}

/** Rough height of a message block, for flows opened before it was ever drawn. */
function messageHeight(block: MessageBlock | undefined): number {
  const items = block?.messages ?? [];
  const lines = (text = "") => text.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 34)), 0);
  const content = items.reduce(
    (sum, item) => sum + 28 + Math.min(lines(item.text), PREVIEW_LINES) * 16 + (item.mediaUrl || item.imageUrl ? 24 : 0),
    0
  );
  return 70 + content + optionsOf(block ?? {}).length * 30 + (questionOf(block ?? {}) ? 60 : 0);
}

export function arrangeLeftToRight<N extends LayoutNode>(nodes: N[], edges: LayoutEdge[]): N[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map<string, LayoutEdge[]>(nodes.map((n) => [n.id, []]));
  for (const e of edges) if (byId.has(e.source) && byId.has(e.target)) out.get(e.source)!.push(e);
  for (const [id, list] of out) {
    const type = byId.get(id)!.type;
    // Buttons in the order the block shows them, whatever order they were connected in.
    const shown = type === "sendMessage" ? optionsOf(byId.get(id)!.data as MessageBlock).map((o) => o.handle) : [];
    const rank = (e: LayoutEdge) => outputRank(e.sourceHandle, type) * 1000 + shown.indexOf(e.sourceHandle ?? "");
    list.sort((a, b) => rank(a) - rank(b));
  }

  // Depth-first from the triggers: gives an order in which every step comes after
  // the ones that lead to it, and finds the edges that go back (loops).
  const state = new Map<string, "open" | "done">();
  const back = new Set<LayoutEdge>();
  const order: string[] = [];
  const visit = (id: string) => {
    state.set(id, "open");
    for (const e of out.get(id)!) {
      if (state.get(e.target) === "open") back.add(e);
      else if (!state.has(e.target)) visit(e.target);
    }
    state.set(id, "done");
    order.unshift(id);
  };
  const triggers = nodes.filter((n) => n.type === "trigger");
  // Reversed because each visit goes to the front: the first trigger ends up first.
  for (const n of [...triggers].reverse()) if (!state.has(n.id)) visit(n.id);
  const connected = [...order];
  const loose = nodes.filter((n) => !state.has(n.id));

  const column = new Map<string, number>(connected.map((id) => [id, 0]));
  for (const id of connected)
    for (const e of out.get(id)!)
      if (!back.has(e)) column.set(e.target, Math.max(column.get(e.target)!, column.get(id)! + 1));

  const height = (id: string) => {
    const node = byId.get(id)!;
    const estimate = node.type === "sendMessage" ? messageHeight(node.data as MessageBlock) : 0;
    return Math.max(node.measured?.height ?? 0, estimate, MIN_HEIGHT);
  };
  const position = new Map<string, { x: number; y: number }>();
  const columns = Math.max(-1, ...column.values()) + 1;
  let bottom = 0;

  for (let c = 0; c < columns; c++) {
    // Each block wants the height of the highest block leading to it.
    const wanted = connected
      .filter((id) => column.get(id) === c)
      .map((id, i) => {
        let y = Infinity;
        let rank = i;
        for (const source of connected) {
          for (const [output, e] of out.get(source)!.entries()) {
            if (e.target !== id || back.has(e)) continue;
            const from = position.get(source)!.y;
            if (from < y) [y, rank] = [from, output];
          }
        }
        return { id, y: y === Infinity ? 0 : y, rank };
      })
      .sort((a, b) => a.y - b.y || a.rank - b.rank);

    let free = 0;
    for (const { id, y } of wanted) {
      const top = Math.max(y, free);
      position.set(id, { x: c * COLUMN, y: top });
      free = top + height(id) + GAP;
    }
    bottom = Math.max(bottom, free);
  }

  // Blocks no trigger leads to wait in a row of their own, under everything.
  loose.forEach((n, i) => position.set(n.id, { x: i * COLUMN, y: bottom }));

  return nodes.map((n) => ({ ...n, position: position.get(n.id)! }));
}

/** Whether most connections go down rather than right, as in flows drawn before the editor was horizontal. */
export function isTopDown(nodes: LayoutNode[], edges: LayoutEdge[]): boolean {
  const at = new Map(nodes.map((n) => [n.id, n.position]));
  let down = 0;
  let right = 0;
  for (const e of edges) {
    const from = at.get(e.source);
    const to = at.get(e.target);
    if (!from || !to) continue;
    if (to.y - from.y > Math.abs(to.x - from.x)) down++;
    else if (to.x > from.x) right++;
  }
  return down > right;
}
