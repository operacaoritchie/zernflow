import type { NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * Cron routes are called by the database's own scheduler with
 * `Authorization: Bearer <secret>`.
 *
 * The secret lives only in the Supabase vault (`zernflow_cron_secret`), so
 * there is no copy to keep in sync here: the database says whether what
 * arrived matches. It is only read from the header, because a secret in the
 * query string ends up in access logs. Anything unexpected is refused.
 */
export async function isCronAuthorized(request: NextRequest): Promise<boolean> {
  const given = /^Bearer\s+([0-9A-Za-z_-]{32,200})\s*$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!given) return false;

  const supabase = await createServiceClient();
  const { data, error } = await supabase.rpc("cron_secret_ok", { p_secret: given });
  if (error) {
    console.error("cron: could not check the secret:", error.message);
    return false;
  }
  return data === true;
}
