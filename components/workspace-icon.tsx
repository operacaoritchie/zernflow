import type { WorkspaceIcon as Icon } from "@/lib/workspace-icon";
import { cn } from "@/lib/utils";

/** The workspace's emoji or picture; without one, `fallback` (an image address). */
export function WorkspaceIcon({
  icon,
  fallback,
  size,
  className,
}: {
  icon: Icon | null | undefined;
  fallback: string;
  size: number;
  className?: string;
}) {
  if (icon?.type === "emoji") {
    return (
      <span
        aria-hidden
        className={cn("inline-flex shrink-0 select-none items-center justify-center leading-none", className)}
        style={{ width: size, height: size, fontSize: Math.round(size * 0.8) }}
      >
        {icon.value}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={icon?.value ?? fallback}
      alt=""
      width={size}
      height={size}
      className={cn("shrink-0 object-cover", className)}
      style={{ width: size, height: size }}
    />
  );
}
