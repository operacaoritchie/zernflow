/**
 * The emoji or picture that stands for a workspace, in workspaces.settings.icon.
 * Pictures are shrunk in the browser and stored in place, so there is no file
 * storage to set up. Shown on the sign-in page too: never put anything private here.
 */
export type WorkspaceIcon = { type: "emoji" | "image"; value: string };

/** Side of the stored picture, in pixels. */
export const ICON_SIZE = 144;
export const MAX_ICON_CHARS = 80_000;

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u;
// No SVG: it can carry scripts.
const IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

const characters = (text: string) => Array.from(new Intl.Segmenter().segment(text), (s) => s.segment);

export function firstEmoji(text: string): string | null {
  return characters(text).find((c) => EMOJI.test(c)) ?? null;
}

/** The icon, or null when it is missing or not something safe to show. */
export function parseWorkspaceIcon(raw: unknown): WorkspaceIcon | null {
  const { type, value } = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (typeof value !== "string" || value.length > MAX_ICON_CHARS) return null;
  if (type === "emoji" && value.length <= 40 && firstEmoji(value) === value) return { type, value };
  if (type === "image" && IMAGE.test(value)) return { type, value };
  return null;
}

const asObject = (settings: unknown) =>
  (settings && typeof settings === "object" ? settings : {}) as Record<string, unknown>;

export const readWorkspaceIcon = (settings: unknown) => parseWorkspaceIcon(asObject(settings).icon);

export function storeWorkspaceIcon(settings: unknown, icon: WorkspaceIcon | null): Record<string, unknown> {
  const { icon: _old, ...rest } = asObject(settings);
  return icon ? { ...rest, icon } : rest;
}
