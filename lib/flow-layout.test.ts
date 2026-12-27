import { describe, expect, it } from "vitest";
import { arrangeLeftToRight, isTopDown } from "./flow-layout";

const node = (id: string, x: number, y: number, type = "sendMessage", data = {}) => ({ id, type, data, position: { x, y } });
const edge = (source: string, target: string, sourceHandle?: string) => ({ source, target, sourceHandle });

// The CURSO flow as it was drawn: top to bottom, two triggers and a retry loop.
const nodes = [
  node("trigger", 50, -48, "trigger"),
  node("invite", 250, 170),
  node("wait1", 250, 340, "action", { actionType: "smartDelay" }),
  node("askTel", 233, 553),
  node("setTel", 243, 901, "action", { actionType: "setCustomField" }),
  node("tag", 250, 1020, "action", { actionType: "addTag" }),
  node("ok", 206, 1114),
  node("setName", 250, 425, "action", { actionType: "setCustomField" }),
  node("wait2", 253, 750, "action", { actionType: "smartDelay" }),
  node("retry", 520, 900),
  node("live", 540, -15, "trigger"),
];
const edges = [
  edge("trigger", "invite"), edge("live", "invite"), edge("invite", "wait1"), edge("wait1", "setName"),
  edge("setName", "askTel"), edge("askTel", "wait2"), edge("wait2", "setTel"),
  edge("setTel", "retry", "invalid"), edge("setTel", "tag"), edge("retry", "wait2"), edge("tag", "ok"),
];
const placed = (list = nodes, links = edges) =>
  new Map(arrangeLeftToRight(list, links).map((n) => [n.id, n.position]));

describe("arrangeLeftToRight", () => {
  it("puts every step to the right of the one before, except the way back of a loop", () => {
    const at = placed();
    for (const e of edges) {
      const forward = !(e.source === "retry" && e.target === "wait2");
      expect(at.get(e.target)!.x > at.get(e.source)!.x, `${e.source} to ${e.target}`).toBe(forward);
    }
  });

  it("keeps the main path on one line and the exception below it", () => {
    const at = placed();
    const main = ["trigger", "invite", "wait1", "setName", "askTel", "wait2", "setTel", "tag", "ok"];
    expect(new Set(main.map((id) => at.get(id)!.y)).size).toBe(1);
    expect(at.get("retry")!.y).toBeGreaterThan(at.get("tag")!.y);
  });

  it("never puts one block on top of another", () => {
    const all = [...placed([...nodes, node("loose", 0, 0)]).values()];
    for (const [i, a] of all.entries())
      for (const b of all.slice(i + 1))
        expect(Math.abs(a.x - b.x) >= 224 || Math.abs(a.y - b.y) >= 130).toBe(true);
  });

  it("leaves room for a block taller than usual", () => {
    const tall = { ...node("a", 0, 0), measured: { height: 400 } };
    const at = placed([node("t", 0, 0, "trigger"), tall, node("b", 0, 0)], [edge("t", "a"), edge("t", "b")]);
    expect(at.get("b")!.y - at.get("a")!.y).toBeGreaterThanOrEqual(400);
  });

  it("stacks the Yes branch over the No branch, whatever order they were connected in", () => {
    const list = [node("t", 0, 0, "trigger"), node("c", 0, 0, "condition"), node("n", 0, 0), node("y", 0, 0)];
    const at = placed(list, [edge("t", "c"), edge("c", "n", "no"), edge("c", "y", "yes")]);
    expect(at.get("y")!.y).toBeLessThan(at.get("n")!.y);
  });

  it("stacks what each button leads to in the order of the buttons, with the next step last", () => {
    const menu = node("m", 0, 0, "sendMessage", { messages: [{ text: "?", buttons: [{ id: "1", title: "A" }, { id: "2", title: "B" }] }] });
    const at = placed(
      [node("t", 0, 0, "trigger"), menu, node("next", 0, 0), node("b", 0, 0), node("a", 0, 0)],
      [edge("t", "m"), edge("m", "next"), edge("m", "b", "opt-2"), edge("m", "a", "opt-1")],
    );
    expect(at.get("a")!.y).toBeLessThan(at.get("b")!.y);
    expect(at.get("b")!.y).toBeLessThan(at.get("next")!.y);
  });

  it("changes positions only", () => {
    const strip = (list: typeof nodes) => list.map((n) => ({ ...n, position: null }));
    expect(strip(arrangeLeftToRight(nodes, edges))).toEqual(strip(nodes));
  });
});

describe("isTopDown", () => {
  it("recognizes a flow drawn from top to bottom", () => expect(isTopDown(nodes, edges)).toBe(true));
  it("leaves an arranged flow as the person left it", () => expect(isTopDown(arrangeLeftToRight(nodes, edges), edges)).toBe(false));
  it("does not touch a flow with nothing connected", () => expect(isTopDown(nodes, [])).toBe(false));
});
