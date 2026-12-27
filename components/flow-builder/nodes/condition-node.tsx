"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import { GitBranch } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/provider";
import { toEditorRule, type ConditionRule } from "@/lib/flow-engine/conditions";
import { NodeAnalyticsBadge } from "../node-analytics-badge";
import { HEADER_HANDLE } from "./handle-style";

export interface ConditionNodeProps {
  label?: string;
  conditions?: ConditionRule[];
  logic?: "and" | "or";
}

const operatorLabels: Record<string, string> = {
  equals: "=",
  not_equals: "!=",
  contains: "contains",
  exists: "exists",
  gt: ">",
  lt: "<",
};

export function ConditionNode({ id, data, selected }: NodeProps) {
  const nodeData = data as ConditionNodeProps;
  const t = useT("builder");
  const label = nodeData.label || t("nodeTypes.condition");
  const conditions = (nodeData.conditions || []).map(toEditorRule);
  const logic = nodeData.logic || "and";

  return (
    <div
      className={cn(
        "relative w-56 rounded-lg border bg-card shadow-sm transition-shadow",
        selected ? "border-amber-500 shadow-md" : "border-border"
      )}
    >
      <NodeAnalyticsBadge nodeId={id} />
      <Handle
        type="target"
        position={Position.Left}
        style={HEADER_HANDLE}
        className="!h-3 !w-3 !border-2 !border-amber-500 !bg-white"
      />
      <div className="flex items-center gap-2 rounded-t-lg bg-amber-500 px-3 py-2 text-white">
        <GitBranch className="h-3.5 w-3.5" />
        <span className="text-xs font-semibold">{t("nodeTypes.condition")}</span>
      </div>
      <div className="p-3">
        <p className="text-sm font-medium">{label}</p>
        {conditions.length > 0 ? (
          <div className="mt-1 space-y-1">
            {conditions.slice(0, 2).map((c, i) => (
              <p key={i} className="text-xs text-muted-foreground">
                {i > 0 && (
                  <span className="font-medium text-amber-600">
                    {t(`logic.${logic}`)}{" "}
                  </span>
                )}
                {c.key || t(`fields.${c.field}`)} {c.operator === "contains" || c.operator === "exists" ? t(`operators.${c.operator}`) : c.operator === "is_phone" ? t("operatorOptions.is_phone") : operatorLabels[c.operator] || c.operator} {c.value}
              </p>
            ))}
            {conditions.length > 2 && (
              <p className="text-xs text-muted-foreground">
                {t("moreCount", { count: conditions.length - 2 })}
              </p>
            )}
          </div>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground italic">{t("noConditions")}</p>
        )}
      </div>
      <div className="border-t border-border py-1">
        <div className="relative px-3 py-1 text-right text-[10px] font-medium text-emerald-600">
          {t("yes")}
          <Handle
            type="source"
            position={Position.Right}
            id="yes"
            className="!h-3 !w-3 !border-2 !border-emerald-500 !bg-white"
          />
        </div>
        <div className="relative px-3 py-1 text-right text-[10px] font-medium text-red-500">
          {t("no")}
          <Handle
            type="source"
            position={Position.Right}
            id="no"
            className="!h-3 !w-3 !border-2 !border-red-500 !bg-white"
          />
        </div>
      </div>
    </div>
  );
}
