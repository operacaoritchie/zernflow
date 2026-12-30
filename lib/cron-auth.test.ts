import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: async () => ({ rpc }) }));

import { isCronAuthorized } from "./cron-auth";

const GOOD = "a".repeat(64);
const call = (authorization?: string) =>
  isCronAuthorized(new Request("https://x.test/api/cron/jobs", { headers: authorization ? { authorization } : {} }) as NextRequest);

describe("cron routes", () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockImplementation(async (_name: string, args: { p_secret: string }) => ({ data: args.p_secret === GOOD, error: null }));
  });
  it("accept only the secret kept in the database vault", async () => {
    expect(await call(`Bearer ${GOOD}`)).toBe(true);
    expect(rpc).toHaveBeenCalledWith("cron_secret_ok", { p_secret: GOOD });
    expect(await call(`Bearer ${"b".repeat(64)}`)).toBe(false);
  });
  it("refuse a missing or malformed header without asking the database", async () => {
    for (const h of [undefined, GOOD, "Bearer short", "Basic " + GOOD]) expect(await call(h)).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("refuse when the database cannot answer", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "down" } });
    expect(await call(`Bearer ${GOOD}`)).toBe(false);
  });
});
