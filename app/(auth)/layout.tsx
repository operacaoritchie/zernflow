import { SignInIconProvider } from "@/components/sign-in-icon";
import { createServiceClient } from "@/lib/supabase/server";
import { readWorkspaceIcon } from "@/lib/workspace-icon";

// The icon can change at any time, so it is read on every visit.
export const dynamic = "force-dynamic";

/**
 * Nobody is signed in here, so there is no current workspace: the icon is that
 * of the first one created, the owner of this installation. Only the icon is read.
 */
async function signInIcon() {
  try {
    const db = await createServiceClient();
    const { data } = await db.from("workspaces").select("icon:settings->icon").order("created_at").limit(1).maybeSingle();
    return readWorkspaceIcon(data);
  } catch {
    // Signing in matters more than the picture.
    return null;
  }
}

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  return <SignInIconProvider icon={await signInIcon()}>{children}</SignInIconProvider>;
}
