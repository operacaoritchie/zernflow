import { describe, expect, it } from "vitest";
import { MAX_ICON_CHARS, firstEmoji, parseWorkspaceIcon, readWorkspaceIcon, storeWorkspaceIcon } from "./workspace-icon";

const png = "data:image/png;base64,iVBORw0KGgo=";

describe("workspace icon", () => {
  it.each(["🦅", "👩🏽‍⚕️", "🇧🇷", "❤️", "1️⃣"])("accepts the emoji %s", (value) => {
    expect(parseWorkspaceIcon({ type: "emoji", value })).toEqual({ type: "emoji", value });
  });
  it("accepts a small PNG, JPEG or WebP picture", () => {
    for (const kind of ["png", "jpeg", "webp"]) {
      const value = `data:image/${kind};base64,AAAA`;
      expect(parseWorkspaceIcon({ type: "image", value })).toEqual({ type: "image", value });
    }
  });
  it.each([
    ["text instead of an emoji", { type: "emoji", value: "RA" }],
    ["a lone digit", { type: "emoji", value: "1" }],
    ["two emojis", { type: "emoji", value: "🦅🦅" }],
    ["an SVG, which can carry scripts", { type: "image", value: "data:image/svg+xml;base64,PHN2Zz4=" }],
    ["an address of another site", { type: "image", value: "https://example.com/a.png" }],
    ["something after the picture", { type: "image", value: `${png}" onerror="x` }],
    ["a picture that is too big", { type: "image", value: `data:image/png;base64,${"A".repeat(MAX_ICON_CHARS)}` }],
    ["nothing", null],
    ["an unknown type", { type: "video", value: png }],
  ])("refuses %s", (_what, raw) => {
    expect(parseWorkspaceIcon(raw)).toBeNull();
  });
  it("takes the first emoji out of what was typed", () => {
    expect(firstEmoji(" oi 🦅🎉")).toBe("🦅");
    expect(firstEmoji("oi 2")).toBeNull();
  });
  it("is stored next to the other settings and can be removed", () => {
    const stored = storeWorkspaceIcon({ confirm_threshold: 50 }, { type: "emoji", value: "🦅" });
    expect(stored).toEqual({ confirm_threshold: 50, icon: { type: "emoji", value: "🦅" } });
    expect(readWorkspaceIcon(stored)).toEqual({ type: "emoji", value: "🦅" });
    expect(storeWorkspaceIcon(stored, null)).toEqual({ confirm_threshold: 50 });
    expect(readWorkspaceIcon(null)).toBeNull();
  });
});
