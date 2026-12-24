import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "@/test/fake-db";
import { signCrmRequest } from "@/lib/crm-lead";

const service = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: service.create }));

import { GET as flows } from "./flows/route";
import { GET as contacts } from "./contacts/route";

const FLOW = "11111111-1111-4111-8111-111111111111";
const call = (path: string, sign = path) => {
  const ts = String(Date.now());
  return new Request(`https://flow.test${path}`, {
    headers: { "x-zernflow-timestamp": ts, "x-zernflow-signature": signCrmRequest("segredo", ts, sign) },
  });
};

beforeEach(() => {
  vi.stubEnv("ZERNCRM_WEBHOOK_SECRET", "segredo");
  vi.stubEnv("ZERNCRM_WORKSPACE_ID", "w1");
  service.create.mockReset().mockResolvedValue(
    fakeDb({ flows: [{ id: FLOW, workspace_id: "w1", name: "CURSO", status: "published", nodes: [], edges: [] }], custom_field_definitions: [] })
  );
});
afterEach(() => vi.unstubAllEnvs());

describe("CRM read routes", () => {
  it("answer a signed call", async () => {
    expect(await (await flows(call("/api/internal/crm/flows"))).json()).toEqual({
      flows: [{ id: FLOW, name: "CURSO", status: "published", hasBlock: false }],
    });
    expect(await (await contacts(call(`/api/internal/crm/contacts?flowId=${FLOW}`))).json()).toEqual({ contacts: [], nextCursor: null });
  });
  it("refuse without a signature or with one made for another address, before touching the database", async () => {
    expect((await flows(new Request("https://flow.test/api/internal/crm/flows"))).status).toBe(401);
    expect((await contacts(call(`/api/internal/crm/contacts?flowId=${FLOW}`, "/api/internal/crm/flows"))).status).toBe(401);
    expect(service.create).not.toHaveBeenCalled();
  });
  it.each(["ZERNCRM_WEBHOOK_SECRET", "ZERNCRM_WORKSPACE_ID"])("503 without %s", async (name) => {
    vi.stubEnv(name, "");
    expect((await flows(call("/api/internal/crm/flows"))).status).toBe(503);
  });
  it("400 for a bad id and 404 for a flow of another workspace", async () => {
    expect((await contacts(call("/api/internal/crm/contacts?flowId=x"))).status).toBe(400);
    const other = FLOW.replace(/1/g, "2");
    expect((await contacts(call(`/api/internal/crm/contacts?flowId=${other}`))).status).toBe(404);
  });
});
