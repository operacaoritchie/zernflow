"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { toEditorRule, type ConditionRule } from "@/lib/flow-engine/conditions";
import { useT } from "@/lib/i18n/provider";
import { PLATFORM_LABELS } from "@/lib/platforms";

interface ConditionPanelData {
  conditions?: ConditionRule[];
  logic?: "and" | "or";
  [key: string]: unknown;
}

interface ConditionPanelProps {
  data: Record<string, unknown>;
  onChange: (data: Record<string, unknown>) => void;
  availableVariables?: string[];
}

const ANY_VALUE = ["equals", "not_equals", "contains", "exists", "gt", "lt", "is_phone"];

/** What can be compared, and the operators that make sense for each. */
const OPERATORS: Record<string, string[]> = {
  tag: ["equals", "not_equals", "contains", "exists"],
  custom_field: ANY_VALUE,
  platform: ["equals", "not_equals"],
  variable: ANY_VALUE,
  is_subscribed: ["equals"],
  last_interaction: ["gt", "lt"],
};

const DEFAULT_VALUE: Record<string, string> = { is_subscribed: "true", platform: "instagram", last_interaction: "24" };

const controlClass =
  "w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500";

export function ConditionPanel({ data: rawData, onChange, availableVariables = [] }: ConditionPanelProps) {
  const data = rawData as ConditionPanelData;
  const t = useT("builder");
  const conditions = (data.conditions || []).map(toEditorRule);
  const logic = data.logic || "and";
  const [fields, setFields] = useState<Array<{ slug: string; name: string }> | null>(null);
  const [tags, setTags] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    const supabase = createClient();
    supabase
      .from("custom_field_definitions")
      .select("slug, name")
      .order("name", { ascending: true })
      .then(({ data: rows }) => alive && setFields(rows ?? []));
    supabase
      .from("tags")
      .select("name")
      .order("name", { ascending: true })
      .then(({ data: rows }) => alive && setTags((rows ?? []).map((row) => row.name)));
    return () => {
      alive = false;
    };
  }, []);

  const addCondition = () => {
    onChange({
      ...data,
      conditions: [...conditions, { field: "tag", operator: "equals", value: "" }],
    });
  };

  const updateCondition = (index: number, updated: ConditionRule) => {
    onChange({ ...data, conditions: conditions.map((c, i) => (i === index ? updated : c)) });
  };

  const removeCondition = (index: number) => {
    onChange({ ...data, conditions: conditions.filter((_, i) => i !== index) });
  };

  // Each field has its own operators and kind of value, so a new one starts clean.
  const changeField = (index: number, field: string) => {
    updateCondition(index, { field, operator: OPERATORS[field][0], value: DEFAULT_VALUE[field] ?? "" });
  };

  const toggleLogic = useCallback(() => {
    onChange({ ...data, logic: logic === "and" ? "or" : "and" });
  }, [data, logic, onChange]);

  return (
    <div className="space-y-4">
      {/* Logic Toggle */}
      {conditions.length > 1 && (
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">{t("condition.match")}</span>
          <button
            type="button"
            onClick={toggleLogic}
            className={cn(
              "rounded-full px-3 py-1 text-xs font-semibold transition-colors",
              logic === "and"
                ? "bg-amber-100 text-amber-700"
                : "bg-blue-100 text-blue-700"
            )}
          >
            {logic === "and" ? t("condition.all") : t("condition.any")}
          </button>
          <span className="text-xs text-muted-foreground">{t("condition.conditionsWord")}</span>
        </div>
      )}

      {/* Conditions List */}
      <div className="space-y-3">
        {conditions.map((condition, index) => (
          <div key={index}>
            {index > 0 && (
              <div className="my-2 flex items-center justify-center">
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase",
                    logic === "and"
                      ? "bg-amber-100 text-amber-600"
                      : "bg-blue-100 text-blue-600"
                  )}
                >
                  {t(`logic.${logic}`)}
                </span>
              </div>
            )}
            <div className="rounded-lg border border-border bg-card p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-medium text-muted-foreground">
                  {t("condition.numbered", { n: index + 1 })}
                </span>
                <button
                  type="button"
                  onClick={() => removeCondition(index)}
                  className="rounded p-1 text-muted-foreground/60 hover:bg-muted hover:text-muted-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>

              {/* Field */}
              <div className="space-y-2">
                <select
                  value={condition.field}
                  onChange={(e) => changeField(index, e.target.value)}
                  className={controlClass}
                >
                  {Object.keys(OPERATORS).map((field) => (
                    <option key={field} value={field}>
                      {t(`fields.${field}`)}
                    </option>
                  ))}
                </select>

                {/* Which custom field or variable */}
                {condition.field === "custom_field" && (
                  <>
                    <select
                      value={condition.key ?? ""}
                      onChange={(e) => updateCondition(index, { ...condition, key: e.target.value })}
                      className={controlClass}
                    >
                      <option value="">{t("condition.selectField")}</option>
                      {/* Keeps a saved choice visible even if the field was removed. */}
                      {condition.key && !fields?.some((f) => f.slug === condition.key) && (
                        <option value={condition.key}>{condition.key}</option>
                      )}
                      {(fields ?? []).map((f) => (
                        <option key={f.slug} value={f.slug}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                    {fields?.length === 0 && (
                      <p className="text-xs text-muted-foreground">{t("condition.noFields")}</p>
                    )}
                  </>
                )}
                {condition.field === "variable" && (
                  <input
                    type="text"
                    list="condition-variables"
                    value={condition.key ?? ""}
                    onChange={(e) => updateCondition(index, { ...condition, key: e.target.value.trim() })}
                    placeholder={t("condition.variablePlaceholder")}
                    className={controlClass}
                  />
                )}

                {/* Operator */}
                <select
                  value={condition.operator}
                  onChange={(e) =>
                    updateCondition(index, { ...condition, operator: e.target.value })
                  }
                  className={controlClass}
                >
                  {/* Keeps an operator saved before this list was narrowed. */}
                  {[...new Set([...(OPERATORS[condition.field] ?? ANY_VALUE), condition.operator])].map((o) => (
                    <option key={o} value={o}>
                      {t(`operatorOptions.${o}`)}
                    </option>
                  ))}
                </select>

                {/* Value (hidden for operators that take none) */}
                {condition.operator !== "exists" && condition.operator !== "is_phone" && (
                  <ValueInput
                    condition={condition}
                    onChange={(value) => updateCondition(index, { ...condition, value })}
                  />
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      <datalist id="condition-variables">
        {availableVariables.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <datalist id="condition-tags">
        {tags.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {/* Add Condition */}
      <button
        type="button"
        onClick={addCondition}
        className="flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border py-3 text-sm font-medium text-muted-foreground transition-colors hover:border-amber-400 hover:text-amber-500"
      >
        <Plus className="h-4 w-4" />
        {t("condition.add")}
      </button>

      {conditions.length === 0 && (
        <p className="text-center text-xs text-muted-foreground">
          {t("condition.hint")}
        </p>
      )}
    </div>
  );
}

function ValueInput({ condition, onChange }: { condition: ConditionRule; onChange: (value: string) => void }) {
  const t = useT("builder");
  const { field, value } = condition;

  if (field === "is_subscribed" || field === "platform") {
    const options: Array<[string, string]> =
      field === "platform" ? Object.entries(PLATFORM_LABELS) : [["true", t("yes")], ["false", t("no")]];
    return (
      <select value={value.toLowerCase()} onChange={(e) => onChange(e.target.value)} className={controlClass}>
        {!options.some(([key]) => key === value.toLowerCase()) && <option value={value.toLowerCase()}>{value}</option>}
        {options.map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
    );
  }

  const hours = field === "last_interaction";
  return (
    <input
      type={hours ? "number" : "text"}
      min={hours ? 0 : undefined}
      list={field === "tag" ? "condition-tags" : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={t(
        hours ? "condition.hoursPlaceholder" : field === "tag" ? "condition.tagPlaceholder" : "condition.valuePlaceholder"
      )}
      className={controlClass}
    />
  );
}
