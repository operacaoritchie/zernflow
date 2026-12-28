import { isPhone } from "./phone";

/** Rules of a Condition node, evaluated the same way by the engine and the test panel. */
export interface ConditionRule {
  /** tag, custom_field, variable, platform, is_subscribed or last_interaction (hours since). */
  field: string;
  /** Slug of the custom field, or name of the variable. */
  key?: string;
  operator: string;
  value: string;
}

export interface ConditionFacts {
  platform?: string;
  isSubscribed: boolean;
  tags: string[];
  customFields: Record<string, string | undefined>;
  variable: (name: string) => string | undefined;
  lastInteractionAt?: string | null;
}

const HOUR_MS = 60 * 60 * 1000;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** People write in capitals and leave accents out: "FEBRE" and "gravida" must match too. */
const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/**
 * Rewrites the older forms ("tag:VIP" equals true, "variable:x", a bare field
 * slug), still used by flows made outside the editor, into the one above.
 */
export function toEditorRule(rule: ConditionRule): ConditionRule {
  const { field, operator, value } = rule;
  if (field.startsWith("tag:")) {
    const has = (value === "false") === (operator === "not_equals");
    return { field: "tag", operator: has ? "equals" : "not_equals", value: field.slice("tag:".length) };
  }
  if (field.startsWith("variable:")) {
    return { ...rule, field: "variable", key: field.slice("variable:".length) };
  }
  const known = ["tag", "custom_field", "variable", "platform", "is_subscribed", "last_interaction", ""];
  return known.includes(field) ? rule : { ...rule, field: "custom_field", key: field };
}

function compare(actual: string | undefined, operator: string, expected: string): boolean {
  switch (operator) {
    case "equals":
      return actual !== undefined && actual !== null && plain(String(actual)) === plain(expected);
    case "not_equals":
      return !compare(actual, "equals", expected);
    case "contains":
      return actual ? plain(String(actual)).includes(plain(expected)) : false;
    case "exists":
      return actual !== undefined && actual !== null && actual !== "";
    case "gt":
      return Number(actual) > Number(expected);
    case "lt":
      return Number(actual) < Number(expected);
    case "is_phone":
      return isPhone(actual);
    default:
      return false;
  }
}

function matches(rawRule: ConditionRule, facts: ConditionFacts): boolean {
  const { field, key = "", operator, value = "" } = toEditorRule(rawRule);
  switch (field) {
    case "tag": {
      const has = facts.tags.some((tag) => same(tag, value));
      if (operator === "equals") return has;
      if (operator === "not_equals") return !has;
      if (operator === "contains") return facts.tags.some((tag) => tag.toLowerCase().includes(value.trim().toLowerCase()));
      return operator === "exists" && facts.tags.length > 0;
    }
    case "platform":
      return compare(facts.platform?.toLowerCase(), operator, value.trim().toLowerCase());
    case "is_subscribed":
      return compare(String(facts.isSubscribed), operator, value);
    case "last_interaction": {
      const at = facts.lastInteractionAt ? new Date(facts.lastInteractionAt).getTime() : NaN;
      return compare(Number.isNaN(at) ? undefined : String((Date.now() - at) / HOUR_MS), operator, value);
    }
    case "variable":
      return compare(facts.variable(key), operator, value);
    case "custom_field":
      return compare(facts.customFields[key], operator, value);
    default:
      return false;
  }
}

/** Every rule must match, unless the node says "or". */
export function evaluateConditions(
  rules: ConditionRule[],
  logic: string | undefined,
  facts: ConditionFacts
): boolean {
  return logic === "or"
    ? rules.some((rule) => matches(rule, facts))
    : rules.every((rule) => matches(rule, facts));
}
