import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { fakeDb } from "@/test/fake-db";

const m = vi.hoisted(() => ({ db: null as unknown, tasks: [] as Promise<unknown>[], executeFlow: vi.fn(async () => true) }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => void m.tasks.push(task()),
}));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: async () => m.db }));
vi.mock("@/lib/zernio-webhook", () => ({ resolveWebhookSecret: async () => "s", verifyWebhookSignature: () => true }));
vi.mock("@/lib/inbox-sync", () => ({ upsertContactForSender: async () => ({ contactId: "c", existed: true }) }));
vi.mock("@/lib/webhook-dispatcher", () => ({ dispatchWebhookEvent: async () => {} }));
vi.mock("@/lib/sequence-processor", () => ({ onContactMessage: async () => {} }));
vi.mock("@/lib/flow-engine/engine", () => ({ executeFlow: m.executeFlow, expectsMessage: async () => true }));

import { POST } from "./route";

async function receive(message: object, metadata?: object) {
  const body = JSON.stringify({
    id: "e1",
    event: "message.received",
    message: { direction: "incoming", text: null, attachments: [], sender: { id: "u", name: "Ana" }, sentAt: "2026-12-23T16:01:06Z", ...message },
    conversation: { id: "z" },
    account: { id: "acc" },
    metadata,
  });
  await POST(new Request("http://x/api/webhooks/late", { method: "POST", body }) as NextRequest);
  await Promise.all(m.tasks);
}

beforeEach(() => {
  m.tasks.length = 0;
  m.executeFlow.mockClear();
  const db = fakeDb({
    channels: [{ id: "ch", workspace_id: "w", platform: "instagram", late_account_id: "acc", is_active: true }],
    workspaces: [{ id: "w" }],
    webhook_events: [],
    conversations: [],
    flow_sessions: [{ id: "s", flow_id: "f", current_node_id: "n", contact_id: "c", channel_id: "ch", status: "active", waiting_for_input: true }],
  });
  m.db = Object.assign(db, { rpc: async () => ({}) });
});

describe("incoming messages and a waiting flow", () => {
  it("hands the reply to the flow", async () => {
    await receive({ text: "11997743856" });
    expect(m.executeFlow).toHaveBeenCalledOnce();
  });

  it("ignores the empty card Instagram sends along with a phone number", async () => {
    // Real shape: the number arrives as text and this follows within a second.
    await receive({ text: "", attachments: [{ type: "template", payload: { generic: { elements: [] } } }] }, { noRenderableContent: true });
    expect(m.executeFlow).not.toHaveBeenCalled();
  });

  it("still hands over a photo sent without text", async () => {
    await receive({ text: "", attachments: [{ type: "image", url: "https://x/y.jpg" }] });
    expect(m.executeFlow).toHaveBeenCalledOnce();
  });
});
