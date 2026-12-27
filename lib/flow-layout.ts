/**
 * Lays a flow out from left to right: each step in the column after the one
 * before it, the main path on one line, other outputs below. Blocks connect at
 * the height of their header, so blocks on one line are aligned by the top.
 */

interface LayoutNode {
  id: string;
  type?: string;
  position: { x: number; y: number };
  measured?: { height?: number };
}

interface LayoutEdge {
  source: string;
  target: string;
  sourceHandle?: string | null;
}

const COLUMN = 320; // block width (224) plus room for the connection
const MIN_HEIGHT = 130;
const GAP = 40;

/** The plain output and "yes" lead; an exception (invalid, no reply) or "no" comes after. */
function outputRank(handle: string | null | undefined): number {
  if (!handle || handle === "yes" || handle === "true") return 0;
  const split = /^split-(\d+)$/.exec(handle);
  return split ? Number(split[1]) : 1;
}

export function arrangeLeftToRight<N extends LayoutNode>(nodes: N[], edges: LayoutEdge[]): N[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map<string, LayoutEdge[]>(nodes.map((n) => [n.id, []]));
  for (const e of edges) if (byId.has(e.source) && byId.has(e.target)) out.get(e.source)!.push(e);
  for (const list of out.values()) list.sort((a, b) => outputRank(a.sourceHandle) - outputRank(b.sourceHandle));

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

  const height = (id: string) => Math.max(byId.get(id)!.measured?.height ?? 0, MIN_HEIGHT);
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
