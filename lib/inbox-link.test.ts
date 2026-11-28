import { describe, expect, it } from "vitest";
import { conversationHref, parseConversationParam, withRequested } from "./inbox-link";

const ID = "6f9619ff-8b86-4011-b42d-00c04fc964ff";

describe("inbox links", () => {
  it("builds the link that opens one conversation", () => {
    expect(conversationHref(ID)).toBe(`/dashboard/inbox?conversation=${ID}`);
  });
  it("accepts only a uuid from the address bar", () => {
    expect(parseConversationParam(ID)).toBe(ID);
    expect(parseConversationParam([ID, "x"])).toBe(ID);
    expect(parseConversationParam("1 or 1=1")).toBeNull();
    expect(parseConversationParam(undefined)).toBeNull();
  });
  it("puts a requested conversation that is not among the recent ones on top, once", () => {
    const recent = [{ id: "a" }, { id: "b" }];
    expect(withRequested(recent, { id: "z" }).map((c) => c.id)).toEqual(["z", "a", "b"]);
    expect(withRequested(recent, { id: "b" }).map((c) => c.id)).toEqual(["a", "b"]);
    expect(withRequested(recent, null)).toEqual(recent);
  });
});
