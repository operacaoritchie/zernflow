import { describe, expect, it } from "vitest";
import { toEditorRule } from "./conditions";

describe("toEditorRule", () => {
  it.each([
    [{ field: "tag:VIP", operator: "equals", value: "true" }, { field: "tag", operator: "equals", value: "VIP" }],
    [{ field: "tag:VIP", operator: "equals", value: "false" }, { field: "tag", operator: "not_equals", value: "VIP" }],
    [{ field: "tag:VIP", operator: "not_equals", value: "true" }, { field: "tag", operator: "not_equals", value: "VIP" }],
    [{ field: "variable:nome", operator: "exists", value: "" }, { field: "variable", key: "nome", operator: "exists", value: "" }],
    [{ field: "cidade", operator: "equals", value: "Recife" }, { field: "custom_field", key: "cidade", operator: "equals", value: "Recife" }],
  ])("rewrites %o", (rule, expected) => expect(toEditorRule(rule)).toEqual(expected));

  it("leaves a rule already in the editor's form alone", () => {
    const rule = { field: "platform", operator: "equals", value: "instagram" };
    expect(toEditorRule(rule)).toBe(rule);
  });
});
