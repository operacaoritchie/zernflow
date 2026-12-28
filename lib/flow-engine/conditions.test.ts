import { describe, expect, it } from "vitest";
import { evaluateConditions, toEditorRule, type ConditionFacts } from "./conditions";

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

describe("text people write", () => {
  const facts = (message: string): ConditionFacts => ({
    isSubscribed: true,
    tags: [],
    customFields: { cidade: "São Paulo" },
    variable: (name) => (name === "message" ? message : undefined),
  });
  const check = (message: string, operator: string, value: string) =>
    evaluateConditions([{ field: "variable", key: "message", operator, value }], "and", facts(message));

  it.each([
    ["ESTOU COM FALTA DE AR", "contains", "falta de ar"],
    ["Febre desde ontem", "contains", "febre"],
    ["perdi a visao", "contains", "perdi a visão"],
    ["to gravida", "contains", "grávida"],
    [" SIM ", "equals", "sim"],
    ["Nao", "equals", "não"],
  ])("ignores capitals and accents: %s %s %s", (message, operator, value) => {
    expect(check(message, operator, value)).toBe(true);
  });
  it("still tells different texts apart", () => {
    expect(check("tudo bem", "contains", "febre")).toBe(false);
    expect(check("sim, quero", "equals", "sim")).toBe(false);
    expect(check("SIM", "not_equals", "sim")).toBe(false);
    expect(check("sim, quero", "not_equals", "sim")).toBe(true);
  });
  it("does the same for custom fields", () => {
    const rule = { field: "custom_field", key: "cidade", operator: "contains", value: "sao paulo" };
    expect(evaluateConditions([rule], "and", facts(""))).toBe(true);
  });
  it("does not match a variable that was never set", () => {
    const rule = { field: "variable", key: "outra", operator: "contains", value: "a" };
    expect(evaluateConditions([rule], "and", facts("a"))).toBe(false);
  });
});
