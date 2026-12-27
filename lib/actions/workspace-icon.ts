"use server";

import { revalidatePath } from "next/cache";
import { getT } from "@/lib/i18n/server";
import { getWorkspace } from "@/lib/workspace";
import { createServiceClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/types/database";
import { parseWorkspaceIcon, storeWorkspaceIcon, type WorkspaceIcon } from "@/lib/workspace-icon";

/** Owner/admin only. null goes back to the default pictures. */
export async function updateWorkspaceIcon(next: WorkspaceIcon | null): Promise<{ error?: string }> {
  const t = await getT("errors");
  const { workspace, role } = await getWorkspace();
  if (role !== "owner" && role !== "admin") return { error: t("noPermission") };

  const icon = next === null ? null : parseWorkspaceIcon(next);
  if (next !== null && !icon) return { error: t("invalidIcon") };

  const service = await createServiceClient();
  const { data: current, error: readError } = await service.from("workspaces").select("settings").eq("id", workspace.id).single();
  if (readError) return { error: readError.message };
  const { error } = await service
    .from("workspaces")
    .update({ settings: storeWorkspaceIcon(current.settings, icon) as unknown as Json })
    .eq("id", workspace.id);
  if (error) return { error: error.message };

  revalidatePath("/dashboard", "layout");
  return {};
}
