"use client";

import { createContext, useContext } from "react";
import type { WorkspaceIcon as Icon } from "@/lib/workspace-icon";
import { WorkspaceIcon } from "@/components/workspace-icon";

const SignInIconContext = createContext<Icon | null>(null);

export function SignInIconProvider({ icon, children }: { icon: Icon | null; children: React.ReactNode }) {
  return <SignInIconContext.Provider value={icon}>{children}</SignInIconContext.Provider>;
}

/** The picture at the top of the sign-in pages. */
export function SignInIcon() {
  return (
    <div className="mb-3 flex justify-center">
      <WorkspaceIcon icon={useContext(SignInIconContext)} fallback="/logo.png" size={48} className="rounded-xl" />
    </div>
  );
}
