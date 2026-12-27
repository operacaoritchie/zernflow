import { describe, expect, it } from "vitest";
import { findOption, optionPayload, tapPayload, optionsOf, parseOptionPayload, withOptionIds } from "./message-block";

const data = {
  messages: [
    { text: "Oi", buttons: [{ id: "a", title: "Quero", type: "postback" as const }, { title: "Site", type: "url" as const, url: "https://x" }] },
    { kind: "delay" as const, seconds: 4 },
    { kind: "question" as const, text: "Qual?", quickReplies: [{ title: "Manhã" }, { title: "Tarde" }] },
  ],
};

describe("options of a message block", () => {
  it("gives an output to each button and quick reply, but not to links", () => {
    expect(optionsOf(data).map((o) => [o.handle, o.title])).toEqual([["opt-a", "Quero"], ["opt-2q0", "Manhã"], ["opt-2q1", "Tarde"]]);
  });
  it("keeps outputs when contents are reordered in the editor", () => {
    const saved = withOptionIds(data);
    const moved = { messages: [saved.messages[2], saved.messages[0]] };
    expect(optionsOf(moved).map((o) => o.handle).sort()).toEqual(optionsOf(data).map((o) => o.handle).sort());
  });
  it("reads back the payload it puts on a button", () => {
    expect(parseOptionPayload(optionPayload("f1", "node_1_2", "opt-a"))).toEqual({ flowId: "f1", nodeId: "node_1_2", handle: "opt-a" });
    expect(parseOptionPayload("GET_STARTED")).toBeNull();
    expect(parseOptionPayload(undefined)).toBeNull();
  });
  it("reads a tap from where each platform puts it", () => {
    // Real shape of a WhatsApp button tap, as Zernio delivers it.
    expect(tapPayload({ interactiveType: "button_reply", interactiveId: "x1" })).toBe("x1");
    expect(tapPayload({ postbackPayload: "x2" })).toBe("x2");
    expect(tapPayload({ quickReplyPayload: "x3" })).toBe("x3");
    expect(tapPayload({ callbackData: "x4" })).toBe("x4");
    expect(tapPayload({ storyReply: {} })).toBeUndefined();
    expect(tapPayload(undefined)).toBeUndefined();
  });
  it("leaves alone the buttons of Zerncrm, which answers on the same accounts", () => {
    expect(parseOptionPayload("zf:30566e48-75df-4a98-a3cd-0e9a4004d488:hora:h13")).toBeNull();
    expect(optionPayload("f1", "n", "opt-a")).not.toMatch(/^zf:/);
  });
  it.each([
    ["the tap", { payload: optionPayload("f1", "n", "opt-2q1") }, "opt-2q1"],
    ["the title typed", { text: " tarde " }, "opt-2q1"],
    ["the number typed, where buttons became a list", { text: "2" }, "opt-2q1"],
    ["anything else", { text: "não sei" }, undefined],
  ])("recognizes %s", (_n, message, handle) => {
    expect(findOption(data, "n", message)?.handle).toBe(handle);
  });
  it("does not take a tap on another block for one of its own", () => {
    expect(findOption(data, "n", { payload: optionPayload("f1", "outro", "opt-a") })).toBeUndefined();
  });
});
