import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "@/test/fake-db";
import { JobRequeueError } from "@/lib/job-errors";
import {
  crmLeadFields,
  listFlowContacts,
  listFlowsForCrm,
  nextCrmTry,
  processCrmLeadJob,
  queueCrmLead,
  signCrmRequest,
  verifyCrmRequest,
} from "./crm-lead";

const NOW = Date.parse("2026-12-24T12:00:00Z");
const at = (min: number) => new Date(NOW - min * 60_000).toISOString();
const node = { id: "n9", type: "action", data: { actionType: "crmLead", nameField: "nome_vaga", phoneField: "telefone_vaga" } };

const tables = () => ({
  flows: [
    { id: "f1", workspace_id: "w1", name: "CURSO", status: "published", nodes: [node], edges: [] },
    { id: "f2", workspace_id: "w1", name: "Live", status: "draft", nodes: [], edges: [] },
    { id: "fx", workspace_id: "w2", name: "Outro", status: "published", nodes: [node], edges: [] },
  ],
  flow_sessions: [
    { id: "s1", flow_id: "f1", contact_id: "c1", channel_id: "ch1", created_at: at(9) },
    { id: "s2", flow_id: "f1", contact_id: "c2", channel_id: "ch1", created_at: at(8) },
    { id: "s3", flow_id: "f2", contact_id: "c3", channel_id: "ch1", created_at: at(7) },
  ],
  channels: [{ id: "ch1", workspace_id: "w1", platform: "instagram", late_account_id: "acc1" }],
  contacts: [
    { id: "c1", workspace_id: "w1", display_name: "ana.ig" },
    { id: "c2", workspace_id: "w1", display_name: "Bia" },
    { id: "c3", workspace_id: "w1", display_name: "Caio" },
  ],
  contact_channels: [
    { contact_id: "c1", channel_id: "ch1", platform_sender_id: "177", platform_username: "ana" },
    { contact_id: "c2", channel_id: "ch1", platform_sender_id: "178", platform_username: null },
    { contact_id: "c3", channel_id: "ch1", platform_sender_id: "179", platform_username: null },
  ],
  custom_field_definitions: [
    { id: "d1", workspace_id: "w1", slug: "telefone_vaga", type: "phone" },
    { id: "d2", workspace_id: "w1", slug: "nome_vaga", type: "text" },
    { id: "d3", workspace_id: "w2", slug: "telefone_vaga", type: "phone" },
  ],
  contact_custom_fields: [
    { contact_id: "c1", field_id: "d1", value: "31977770001", updated_at: at(5) },
    { contact_id: "c1", field_id: "d2", value: "Ana Souza", updated_at: at(6) },
    { contact_id: "c2", field_id: "d1", value: "31977770002", updated_at: at(4) },
    { contact_id: "c3", field_id: "d1", value: "31977770003", updated_at: at(3) },
  ],
  scheduled_jobs: [] as Record<string, unknown>[],
});
const db = (t = tables(), failOn: string[] = []) => fakeDb(t, failOn) as never;
const payload = (min = 0) => ({ sessionId: "s1", nodeId: "n9", nameField: "nome_vaga", phoneField: "telefone_vaga", capturedAt: at(min) });
const fetchMock = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal("fetch", fetchMock.mockReset().mockResolvedValue(new Response("{}", { status: 200 })));
  vi.stubEnv("ZERNCRM_URL", "https://crm.test/");
  vi.stubEnv("ZERNCRM_WEBHOOK_SECRET", "segredo");
  vi.stubEnv("ZERNCRM_WORKSPACE_ID", "w1");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("signature", () => {
  it("accepts its own signature and refuses another body, secret or an old timestamp", () => {
    const ts = String(NOW);
    const sig = signCrmRequest("segredo", ts, "corpo");
    expect(verifyCrmRequest("corpo", ts, sig, "segredo", NOW)).toBe(true);
    expect(verifyCrmRequest("outro", ts, sig, "segredo", NOW)).toBe(false);
    expect(verifyCrmRequest("corpo", ts, sig, "x", NOW)).toBe(false);
    expect(verifyCrmRequest("corpo", ts, sig, "segredo", NOW + 5 * 60_000 + 1)).toBe(false);
    expect(verifyCrmRequest("corpo", null, null, "segredo", NOW)).toBe(false);
    expect(verifyCrmRequest("corpo", ts, sig, "", NOW)).toBe(false);
  });
  // Same vector as the CRM side: if one changes the algorithm, its test breaks.
  it("matches the CRM's algorithm", () => {
    expect(signCrmRequest("segredo", "1700000000000", "{}")).toBe("da741699d06456ee8d64774914d2ad87f8ca27ff4265de74eddda8555cb016e0");
  });
});

describe("nextCrmTry", () => {
  it("waits as long as the lead has been waiting, between 1 minute and 1 hour, and stops at 24 h", () => {
    const wait = (min: number) => {
      const next = nextCrmTry(at(min), NOW);
      return next && (next.getTime() - NOW) / 60_000;
    };
    expect([0, 1, 10, 60, 300, 23 * 60].map(wait)).toEqual([1, 1, 10, 60, 60, 60]);
    expect(wait(24 * 60)).toBeNull();
    expect(nextCrmTry("nada", NOW)).toBeNull();
  });
});

describe("queueCrmLead", () => {
  it("queues ids and field names only: no phone or name in the job", async () => {
    const t = tables();
    await queueCrmLead(db(t), { sessionId: "s1", nodeId: "n9", data: node.data });
    expect(t.scheduled_jobs).toHaveLength(1);
    expect(t.scheduled_jobs[0]).toMatchObject({ type: "crm_lead", payload: payload(0) });
  });
  it("a queue failure never breaks the conversation", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(queueCrmLead(db(tables(), ["scheduled_jobs"]), { sessionId: "s1", nodeId: "n9", data: node.data })).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
  });
});

describe("processCrmLeadJob", () => {
  it("sends the signed lead", async () => {
    await processCrmLeadJob(db(), payload());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://crm.test/api/webhooks/zernflow");
    expect(JSON.parse(init.body)).toEqual({
      deliveryId: "s1:n9", flowId: "f1", flowName: "CURSO", contactId: "c1", accountId: "acc1", platform: "instagram",
      personId: "177", username: "ana", name: "Ana Souza", phone: "31977770001", capturedAt: at(0),
    });
    expect(verifyCrmRequest(init.body, init.headers["x-zernflow-timestamp"], init.headers["x-zernflow-signature"], "segredo", NOW)).toBe(true);
  });
  it("without a name field value uses the profile name", async () => {
    await processCrmLeadJob(db(), { ...payload(), sessionId: "s2" });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ name: "Bia", phone: "31977770002", username: null });
  });
  it("on WhatsApp the phone is the person's number", async () => {
    const t = tables();
    t.channels[0].platform = "whatsapp";
    t.contact_custom_fields = [];
    await processCrmLeadJob(db(t), payload());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ platform: "whatsapp", phone: "177" });
  });
  it.each([
    ["CRM refuses", () => fetchMock.mockResolvedValue(new Response("", { status: 500 }))],
    ["CRM is down", () => fetchMock.mockRejectedValue(new Error("fetch failed"))],
    ["the link is not configured", () => vi.stubEnv("ZERNCRM_URL", "")],
  ])("%s: goes back to the queue without counting an attempt", async (_n, arrange) => {
    arrange();
    const err = await processCrmLeadJob(db(), payload(10)).catch((e) => e);
    expect(err).toBeInstanceOf(JobRequeueError);
    expect((err as JobRequeueError).runAt.getTime()).toBe(NOW + 10 * 60_000);
  });
  it("a failed read is retried too, instead of sending half a lead", async () => {
    await expect(processCrmLeadJob(db(tables(), ["contact_custom_fields"]), payload(1))).rejects.toBeInstanceOf(JobRequeueError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("after 24 h gives up with an ordinary error", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 500 }));
    const err = await processCrmLeadJob(db(), payload(24 * 60)).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(JobRequeueError);
  });
  it("another workspace's lead never leaves", async () => {
    vi.stubEnv("ZERNCRM_WORKSPACE_ID", "w2");
    await processCrmLeadJob(db(), payload());
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("contact or session deleted meanwhile: nothing to send", async () => {
    await processCrmLeadJob(db(), { ...payload(), sessionId: "gone" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("what the CRM reads", () => {
  it("lists the workspace's flows and whether they have the block", async () => {
    expect(await listFlowsForCrm(db(), "w1")).toEqual([
      { id: "f1", name: "CURSO", status: "published", hasBlock: true },
      { id: "f2", name: "Live", status: "draft", hasBlock: false },
    ]);
  });
  it("fields come from the block, or from what the flow asks", () => {
    const types = new Map([["telefone_vaga", "phone"], ["nome_vaga", "text"], ["cpf", "text"]]);
    expect(crmLeadFields([node], [], types)).toEqual({ nameField: "nome_vaga", phoneField: "telefone_vaga" });
    const asks = [
      { id: "t", type: "trigger", data: {} },
      { id: "a", type: "setCustomField", data: { fieldSlug: "cpf" } },
      { id: "b", type: "action", data: { actionType: "setCustomField", fieldSlug: "nome_vaga" } },
      { id: "c", type: "setCustomField", data: { fieldSlug: "telefone_vaga" } },
    ];
    const edges = [{ source: "t", target: "a" }, { source: "a", target: "b" }, { source: "b", target: "c" }];
    expect(crmLeadFields(asks, edges, types)).toEqual({ nameField: "nome_vaga", phoneField: "telefone_vaga" });
    expect(crmLeadFields([], [], types)).toBeNull();
  });
  it("lists who left the phone in that flow, page by page", async () => {
    const first = await listFlowContacts(db(), "w1", "f1", null, 1);
    expect(first!.contacts).toEqual([expect.objectContaining({ deliveryId: "import:f1:c1", contactId: "c1", personId: "177", name: "Ana Souza", phone: "31977770001", capturedAt: at(5) })]);
    const second = await listFlowContacts(db(), "w1", "f1", first!.nextCursor, 1);
    expect(second!.contacts.map((c) => c.contactId)).toEqual(["c2"]);
    // c3 left a phone, but went through another flow.
    const third = await listFlowContacts(db(), "w1", "f1", second!.nextCursor, 1);
    expect(third!.contacts).toEqual([]);
    expect((await listFlowContacts(db(), "w1", "f1", null, 100))!.nextCursor).toBeNull();
  });
  it("another workspace's flow does not exist", async () => {
    expect(await listFlowContacts(db(), "w1", "fx", null)).toBeNull();
  });
  it("a failed read throws: a short list must not look complete", async () => {
    await expect(listFlowContacts(db(tables(), ["flow_sessions"]), "w1", "f1", null)).rejects.toThrow();
  });
});
