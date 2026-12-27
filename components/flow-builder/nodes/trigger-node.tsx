"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/provider";
import { NodeAnalyticsBadge } from "../node-analytics-badge";
import { HEADER_HANDLE } from "./handle-style";

export interface TriggerNodeProps {
  label?: string;
  triggerType?: string;
  keywords?: Array<{ value: string; matchType: string }>;
  alsoMatchInDms?: boolean;
  channelId?: string;
  channelLabel?: string;
}

const triggerLabels: Record<string, string> = {
  keyword: "Keyword",
  postback: "Button Click",
  quick_reply: "Quick Reply",
  welcome: "Welcome Message",
  default: "Default Reply",
  comment_keyword: "Comment Keyword",
  live_comment: "Live Comment",
};

export function TriggerNode({ id, data, selected }: NodeProps) {
  const nodeData = data as TriggerNodeProps;
  const t = useT("builder");
  const triggerType = nodeData.triggerType || "keyword";
  const typeLabel = triggerType in triggerLabels ? t(`triggerTypes.${triggerType}`) : triggerType;
  const label = nodeData.label || typeLabel || t("nodeTypes.trigger");

  return (
    <div
      className={cn(
        "relative w-56 rounded-lg border bg-card shadow-sm transition-shadow",
        selected ? "border-emerald-500 shadow-md" : "border-border"
      )}
    >
      <NodeAnalyticsBadge nodeId={id} />
      <div className="flex items-center gap-2 rounded-t-lg bg-emerald-500 px-3 py-2 text-white">
        <Zap className="h-3.5 w-3.5" />
        <span className="text-xs font-semibold">{t("nodeTypes.trigger")}</span>
      </div>
      <div className="p-3">
        <div className="flex items-center gap-1.5">
          <p className="text-sm font-medium">{label}</p>
          {triggerType === "comment_keyword" && nodeData.alsoMatchInDms === true && (
            <span className="rounded-sm bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              {t("alsoInDms")}
            </span>
          )}
        </div>
        <p className="mt-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
          {nodeData.channelId ? nodeData.channelLabel || t("trigger.unknownChannel") : t("trigger.allChannels")}
        </p>
        {nodeData.keywords && nodeData.keywords.length > 0 && (
          <p className="mt-1 text-xs text-muted-foreground">
            {t("keywordsList", {
              list: nodeData.keywords
                .slice(0, 3)
                .map((k) => k.value)
                .join(", "),
            })}
            {nodeData.keywords.length > 3 && ` ${t("moreCount", { count: nodeData.keywords.length - 3 })}`}
          </p>
        )}
        {!nodeData.keywords?.length && triggerType !== "keyword" && (
          <p className="mt-1 text-xs text-muted-foreground">
            {typeLabel}
          </p>
        )}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        style={HEADER_HANDLE}
        className="!h-3 !w-3 !border-2 !border-emerald-500 !bg-white"
      />
    </div>
  );
}
