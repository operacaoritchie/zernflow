import { describe, expect, it, vi } from "vitest";
import { fakeDb } from "@/test/fake-db";
import { validateFlow } from "@/lib/flow-validate";
import { executeFlow } from "./engine";
import { toEditorNode, toEngineNode } from "./normalize-nodes";

vi.mock("@/lib/webhook-dispatcher", () => ({ dispatchWebhookEvent: vi.fn(async () => {}) }));

const data = { nameField: "nome", phoneField: "fone" };
const run = async (crm: Record<string, unknown>, failOn: string[] = []) => {
  const t: Record<string, Record<string, unknown>[]> = {
    flows: [{
      id: "f1", status: "published",
      nodes: [{ id: "t", type: "trigger", data: {} }, crm, { id: "u", type: "unsubscribe", data: {} }],
      edges: [{ id: "1", source: "t", target: "n" }, { id: "2", source: "n", target: "u" }],
    }],
    flow_sessions: [], channels: [{ id: "ch", platform: "instagram", late_account_id: "a" }],
    contacts: [{ id: "c", is_subscribed: true }], bot_fields: [], analytics_events: [], scheduled_jobs: [],
  };
  await executeFlow(fakeDb(t, failOn) as never, {
    triggerId: "t", flowId: "f1", channelId: "ch", contactId: "c", conversationId: "cv", workspaceId: "w", incomingMessage: {},
  });
  return t;
};

describe("crmLead node", () => {
  it.each([
    ["builder", { id: "n", type: "action", data: { ...data, actionType: "crmLead" } }],
    ["engine", { id: "n", type: "crmLead", data }],
  ])("queues the lead and the flow goes on (%s shape)", async (_n, node) => {
    const t = await run(node);
    expect(t.scheduled_jobs).toEqual([
      expect.objectContaining({ type: "crm_lead", payload: expect.objectContaining({ nodeId: "n", sessionId: t.flow_sessions[0].id, ...data }) }),
    ]);
    expect(t.contacts[0].is_subscribed).toBe(false);
  });
  it("the flow goes on even when the queue fails", async () => {
    expect((await run({ id: "n", type: "crmLead", data }, ["scheduled_jobs"])).contacts[0].is_subscribed).toBe(false);
  });
  it("opens in the editor from either shape", () => {
    const engine = { id: "n", type: "crmLead", data };
    expect(toEngineNode(toEditorNode(engine)).type).toBe("crmLead");
  });
});

describe("crmLead validation", () => {
  const report = (d: Record<string, unknown>) =>
    validateFlow(
      [
        { id: "t", type: "trigger", data: { triggerType: "welcome" }, position: { x: 0, y: 0 } },
        { id: "n", type: "crmLead", data: d, position: { x: 1, y: 0 } },
      ],
      [{ id: "e", source: "t", target: "n" }],
      { fieldTypes: new Map([["fone", "phone"], ["nome", "text"]]) }
    );
  it("needs an existing phone field and warns when it is not of type phone", () => {
    expect(report(data).valid).toBe(true);
    expect(report({}).errors.map((e) => e.code)).toContain("crm_no_phone_field");
    expect(report({ phoneField: "sumiu" }).errors.map((e) => e.code)).toContain("field_not_found");
    expect(report({ phoneField: "nome" }).warnings.map((e) => e.code)).toContain("crm_field_not_phone");
  });
});
