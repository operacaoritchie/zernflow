"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/provider";
import { NodeAnalyticsBadge } from "../node-analytics-badge";
import { HEADER_HANDLE } from "./handle-style";

export interface AiResponseNodeProps {
  label?: string;
  systemPrompt?: string;
  model?: string;
}

export function AiResponseNode({ id, data, selected }: NodeProps) {
  const nodeData = data as AiResponseNodeProps;
  const t = useT("builder");
  const label = nodeData.label || t("nodeTypes.aiResponse");
  const prompt = nodeData.systemPrompt;

  return (
    <div
      className={cn(
        "relative w-56 rounded-lg border bg-card shadow-sm transition-shadow",
        selected ? "border-violet-500 shadow-md" : "border-border"
      )}
    >
      <NodeAnalyticsBadge nodeId={id} />
      <Handle
        type="target"
        position={Position.Left}
        style={HEADER_HANDLE}
        className="!h-3 !w-3 !border-2 !border-violet-500 !bg-white"
      />
      <div className="flex items-center gap-2 rounded-t-lg bg-violet-500 px-3 py-2 text-white">
        <Sparkles className="h-3.5 w-3.5" />
        <span className="text-xs font-semibold">{t("nodeTypes.aiResponse")}</span>
      </div>
      <div className="p-3">
        <p className="text-sm font-medium">{label}</p>
        {prompt ? (
          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
            {prompt}
          </p>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground italic">{t("noPrompt")}</p>
        )}
        {nodeData.model && (
          <div className="mt-2">
            <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-medium text-violet-700">
              {nodeData.model}
            </span>
          </div>
        )}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        style={HEADER_HANDLE}
        className="!h-3 !w-3 !border-2 !border-violet-500 !bg-white"
      />
    </div>
  );
}
