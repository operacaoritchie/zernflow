"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import { MessageSquare } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/provider";
import { NodeAnalyticsBadge } from "../node-analytics-badge";
import { HEADER_HANDLE } from "./handle-style";

export interface SendMessageNodeProps {
  label?: string;
  messages?: Array<{
    text?: string;
    imageUrl?: string;
    quickReplies?: Array<{ title: string; payload: string }>;
    buttons?: Array<{ title: string; type: string; payload?: string; url?: string }>;
  }>;
}

export function SendMessageNode({ id, data, selected }: NodeProps) {
  const nodeData = data as SendMessageNodeProps;
  const t = useT("builder");
  const label = nodeData.label || t("nodeTypes.sendMessage");
  const firstMessage = nodeData.messages?.[0];
  const messageCount = nodeData.messages?.length || 0;
  const buttonCount =
    nodeData.messages?.reduce(
      (acc, m) => acc + (m.buttons?.length || 0) + (m.quickReplies?.length || 0),
      0
    ) || 0;

  return (
    <div
      className={cn(
        "relative w-56 rounded-lg border bg-card shadow-sm transition-shadow",
        selected ? "border-blue-500 shadow-md" : "border-border"
      )}
    >
      <NodeAnalyticsBadge nodeId={id} />
      <Handle
        type="target"
        position={Position.Left}
        style={HEADER_HANDLE}
        className="!h-3 !w-3 !border-2 !border-blue-500 !bg-white"
      />
      <div className="flex items-center gap-2 rounded-t-lg bg-blue-500 px-3 py-2 text-white">
        <MessageSquare className="h-3.5 w-3.5" />
        <span className="text-xs font-semibold">{t("nodeTypes.sendMessage")}</span>
      </div>
      <div className="p-3">
        <p className="text-sm font-medium">{label}</p>
        {firstMessage?.text && (
          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
            {firstMessage.text}
          </p>
        )}
        {!firstMessage?.text && firstMessage?.imageUrl && (
          <p className="mt-1 text-xs text-muted-foreground">{t("imageMessage")}</p>
        )}
        {!firstMessage && (
          <p className="mt-1 text-xs text-muted-foreground italic">{t("noMessage")}</p>
        )}
        <div className="mt-2 flex gap-2">
          {messageCount > 1 && (
            <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
              {t("messageCount", { count: messageCount })}
            </span>
          )}
          {buttonCount > 0 && (
            <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
              {t("buttonCount", { count: buttonCount })}
            </span>
          )}
        </div>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        style={HEADER_HANDLE}
        className="!h-3 !w-3 !border-2 !border-blue-500 !bg-white"
      />
    </div>
  );
}
