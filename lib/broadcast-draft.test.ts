import { describe, expect, it } from "vitest";
import { durationMinutes, formatParam, parseParam, renderTemplate, sentTagOf, tagFilter, parseTagFilter, newBroadcastName } from "./broadcast-draft";

describe("audience by tags", () => {
  it("is anyone with one of the tags, except who has any excluded tag", () => {
    const f = tagFilter(["lead-vaga", "lista-jan"], ["aluno"]);
    expect(f).toEqual({
      combinator: "and",
      groups: [
        { combinator: "or", rules: [{ field: "has_tag", operator: "equals", value: "lead-vaga" }, { field: "has_tag", operator: "equals", value: "lista-jan" }] },
        { combinator: "and", rules: [{ field: "missing_tag", operator: "equals", value: "aluno" }] },
      ],
    });
    expect(parseTagFilter(f)).toEqual({ include: ["lead-vaga", "lista-jan"], exclude: ["aluno"] });
    expect(parseTagFilter(tagFilter(["a"], []))).toEqual({ include: ["a"], exclude: [] });
  });
  it("leaves any other filter to the advanced editor", () => {
    expect(parseTagFilter(null)).toBeNull();
    expect(parseTagFilter({ combinator: "and", groups: [{ combinator: "and", rules: [{ field: "platform", operator: "equals", value: "instagram" }] }] })).toBeNull();
    // "has a AND has b" is not what the tag picker means
    expect(parseTagFilter({ combinator: "and", groups: [{ combinator: "and", rules: [{ field: "has_tag", operator: "equals", value: "a" }, { field: "has_tag", operator: "equals", value: "b" }] }] })).toBeNull();
    expect(parseTagFilter({ combinator: "or", groups: tagFilter(["a"], ["b"]).groups })).toBeNull();
  });
});

describe("template variables", () => {
  it("are a contact field with a text for when it is empty, or fixed text", () => {
    expect(formatParam("first_name", "tudo bem")).toBe("{{first_name|tudo bem}}");
    expect(formatParam("cidade", "")).toBe("{{cidade}}");
    expect(formatParam("", "curso de janeiro")).toBe("curso de janeiro");
    expect(formatParam("first_name", "a}}b|c")).toBe("{{first_name|abc}}");
  });
  it("come back the same way", () => {
    expect(parseParam("{{first_name|tudo bem}}")).toEqual({ source: "first_name", text: "tudo bem" });
    expect(parseParam("{{ cidade }}")).toEqual({ source: "cidade", text: "" });
    expect(parseParam("{{first_name|tudo }}").text).toBe("tudo "); // still being typed
    expect(parseParam("curso de janeiro")).toEqual({ source: "", text: "curso de janeiro" });
    expect(parseParam("Dra. {{first_name}}")).toEqual({ source: "", text: "Dra. {{first_name}}" });
  });
  it("fill the header first, then the body", () => {
    expect(renderTemplate("Oi {{1}}", "{{1}} e {{2}}, {{1}}!", ["Ana", "A", "B"])).toEqual({ header: "Oi Ana", body: "A e B, A!" });
    expect(renderTemplate(null, "Oi {{1}}", [""])).toEqual({ header: null, body: "Oi {{1}}" });
  });
});

describe("the rest of the draft", () => {
  it("estimates how long the sending takes", () => {
    expect(durationMinutes(0)).toBe(0);
    expect(durationMinutes(1)).toBe(1);
    expect(durationMinutes(386)).toBe(26);
  });
  it("reads the tag given to who receives it", () => {
    expect(sentTagOf({ text: "x", tagOnSent: " convite-recebeu " })).toBe("convite-recebeu");
    expect(sentTagOf({ text: "x" })).toBeNull();
    expect(sentTagOf(null)).toBeNull();
  });
});

describe("renaming", () => {
  it("trims the new name", () => {
    expect(newBroadcastName("  Live 07/01  ", "tez")).toBe("Live 07/01");
  });
  it("is nothing to save when empty or unchanged", () => {
    expect(newBroadcastName("   ", "tez")).toBeNull();
    expect(newBroadcastName(" tez ", "tez")).toBeNull();
  });
});
