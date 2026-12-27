"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Upload } from "lucide-react";
import { useT } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import { updateWorkspaceIcon } from "@/lib/actions/workspace-icon";
import { ICON_SIZE, MAX_ICON_CHARS, firstEmoji, type WorkspaceIcon as Icon } from "@/lib/workspace-icon";
import { WorkspaceIcon } from "@/components/workspace-icon";
import { defaultAvatar } from "@/components/workspace-switcher";

const SUGGESTIONS = ["🦅", "💉", "✨", "💎", "👑", "🏥", "🩺", "👩‍⚕️", "👨‍⚕️", "💆‍♀️", "💋", "🌟", "🚀", "🔥", "💬", "🤖", "🎓", "📱", "❤️", "🌿"];

/** Crops the picture to a square and shrinks it to a few KB, in the browser. */
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = ICON_SIZE;
    const c = canvas.getContext("2d");
    if (!c || !side) throw new Error("unreadable picture");
    c.imageSmoothingQuality = "high";
    c.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, ICON_SIZE, ICON_SIZE);
    // Safari has no WebP encoder and answers with a PNG, which may be too big.
    const small = canvas.toDataURL("image/webp", 0.9);
    return small.length <= MAX_ICON_CHARS ? small : canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Settings → General: the emoji or picture of the workspace. Saves on choice. */
export function WorkspaceIconSettings({ workspaceId, initial, canEdit }: { workspaceId: string; initial: Icon | null; canEdit: boolean }) {
  const t = useT("settings");
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [icon, setIcon] = useState(initial);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(next: Icon | null) {
    const before = icon;
    setBusy(true);
    setMessage(null);
    setIcon(next);
    const { error } = await updateWorkspaceIcon(next).catch(() => ({ error: t("saveFailed") }));
    setBusy(false);
    if (error) {
      setIcon(before);
      setMessage({ ok: false, text: error });
      return;
    }
    setMessage({ ok: true, text: t("icon.saved") });
    router.refresh();
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    let value: string;
    try {
      value = await shrink(file);
    } catch {
      setMessage({ ok: false, text: t("icon.unreadable") });
      return;
    }
    await save({ type: "image", value });
  }

  function handleTyped(text: string) {
    const emoji = firstEmoji(text);
    setTyped(emoji ? "" : text);
    if (emoji) save({ type: "emoji", value: emoji });
  }

  return (
    <div className="mt-4">
      <p className="text-xs font-medium text-muted-foreground">{t("icon.label")}</p>
      <p className="mt-1 text-xs text-muted-foreground">{t("icon.hint")}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span className="flex h-16 w-16 items-center justify-center rounded-xl border border-border bg-muted/40">
          <WorkspaceIcon icon={icon} fallback={defaultAvatar(workspaceId, 48)} size={48} className="rounded-lg" />
        </span>
        {canEdit && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-accent disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {t("icon.upload")}
            </button>
            {icon && (
              <button
                type="button"
                disabled={busy}
                onClick={() => save(null)}
                className="rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-accent disabled:opacity-50"
              >
                {t("icon.reset")}
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              aria-label={t("icon.upload")}
              onChange={(e) => {
                handleFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </>
        )}
      </div>
      {canEdit && (
        <div className="mt-3 flex flex-wrap items-center gap-1">
          {SUGGESTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              disabled={busy}
              aria-label={emoji}
              aria-pressed={icon?.value === emoji}
              onClick={() => save({ type: "emoji", value: emoji })}
              className={cn(
                "flex h-10 w-10 items-center justify-center rounded-lg text-xl hover:bg-accent disabled:opacity-50",
                icon?.value === emoji && "bg-accent ring-2 ring-ring"
              )}
            >
              {emoji}
            </button>
          ))}
          <input
            type="text"
            value={typed}
            disabled={busy}
            onChange={(e) => handleTyped(e.target.value)}
            placeholder={t("icon.other")}
            aria-label={t("icon.other")}
            className="h-10 w-36 rounded-lg border border-input bg-background px-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>
      )}
      <p role="status" className={cn("mt-2 min-h-4 text-xs", message?.ok ? "text-green-600 dark:text-green-400" : "text-destructive")}>
        {message?.text}
      </p>
    </div>
  );
}
