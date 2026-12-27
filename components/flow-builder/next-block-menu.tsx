"use client";

import { useEffect, useRef } from "react";
import { useT } from "@/lib/i18n/provider";
import { PALETTE, type PaletteItem } from "./node-palette";

const WIDTH = 224;
const HEIGHT = 380;

/** Opens where a connection was dropped: pick a block and it comes connected. */
export function NextBlockMenu({
  at,
  onPick,
  onClose,
}: {
  at: { x: number; y: number };
  onPick: (item: PaletteItem) => void;
  onClose: () => void;
}) {
  const t = useT("builder");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.querySelector("button")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40" onClick={onClose}>
      <div
        ref={ref}
        role="menu"
        aria-label={t("connectTitle")}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: WIDTH,
          maxHeight: HEIGHT,
          left: Math.max(8, Math.min(at.x, window.innerWidth - WIDTH - 8)),
          top: Math.max(8, Math.min(at.y - 16, window.innerHeight - HEIGHT - 8)),
        }}
        className="absolute overflow-y-auto rounded-lg border border-border bg-card py-1 shadow-xl"
      >
        <p className="px-3 py-1.5 text-xs font-semibold text-foreground">{t("connectTitle")}</p>
        {PALETTE.filter((category) => category.name !== "triggers").map((category) => (
          <div key={category.name} className="border-t border-border py-1">
            {category.items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.nodeType}
                  type="button"
                  role="menuitem"
                  onClick={() => onPick(item)}
                  className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm text-foreground hover:bg-accent focus:bg-accent focus:outline-none"
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  {t(`nodeTypes.${item.nodeType}`)}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
