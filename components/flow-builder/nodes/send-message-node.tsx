"use client";

import { useEffect } from "react";
import { Handle, Position, useUpdateNodeInternals, type NodeProps } from "@xyflow/react";
import { Clock, Link2, MessageSquare, MessageCircleQuestion, Paperclip } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/provider";
import { optionsOf, questionOf, type MessageBlock, type MessageItem, type MessageOption } from "@/lib/flow-engine/message-block";
import { PREVIEW_LINES } from "@/lib/flow-layout";
import { NodeAnalyticsBadge } from "../node-analytics-badge";
import { HEADER_HANDLE } from "./handle-style";

const dot = "!h-3 !w-3 !border-2 !bg-white";

export function SendMessageNode({ id, data, selected }: NodeProps) {
  const block = data as MessageBlock & { label?: string };
  const t = useT("builder");
  const items = block.messages ?? [];
  const question = questionOf(block);
  const options = optionsOf(block);

  // The canvas measures outputs once; tell it when a button or question comes or goes.
  const outputs = [...options.map((o) => o.handle), question ? "timeout" : ""].join();
  const updateNodeInternals = useUpdateNodeInternals();
  useEffect(() => updateNodeInternals(id), [id, outputs, updateNodeInternals]);

  return (
    <div
      className={cn(
        "relative w-64 rounded-lg border bg-card shadow-sm transition-shadow",
        selected ? "border-blue-500 shadow-md" : "border-border"
      )}
    >
      <NodeAnalyticsBadge nodeId={id} />
      <Handle type="target" position={Position.Left} style={HEADER_HANDLE} className={cn(dot, "!border-blue-500")} />
      {/* Next step, level with its label at the bottom. It comes first in the DOM
          because a connection without an output name is drawn from the first one. */}
      <Handle
        type="source"
        position={Position.Right}
        style={{ top: "auto", bottom: 2 }}
        className={cn(dot, "!border-blue-500")}
      />
      <div className="flex items-center gap-2 rounded-t-lg bg-blue-500 px-3 py-2 text-white">
        <MessageSquare className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate text-xs font-semibold">{block.label || t("nodeTypes.sendMessage")}</span>
      </div>

      <div className="space-y-2 p-3">
        {items.length === 0 && <p className="text-xs italic text-muted-foreground">{t("noMessage")}</p>}
        {items.map((item, i) => (
          <Content key={i} item={item} index={i} />
        ))}
      </div>

      {question && (
        <div className="relative border-t border-border px-3 py-1.5 text-right text-[10px] font-medium text-red-500">
          {t("msg.notAnswered")}
          <Handle type="source" position={Position.Right} id="timeout" className={cn(dot, "!border-red-500")} />
        </div>
      )}
      <div className="relative border-t border-border px-3 py-1.5 text-right text-[10px] font-medium text-muted-foreground">
        {t("msg.nextStep")}
      </div>
    </div>
  );
}

function Content({ item, index }: { item: MessageItem; index: number }) {
  const t = useT("builder");

  if (item.kind === "delay") {
    return (
      <Note>
        <Clock className="h-3 w-3" /> {t("msg.waitingSeconds", { n: item.seconds ?? 0 })}
      </Note>
    );
  }

  const isQuestion = item.kind === "question";
  const media = item.mediaUrl || item.imageUrl;
  return (
    <>
      <div className={cn("rounded-lg bg-muted text-xs", isQuestion && !item.text && "border border-dashed border-border")}>
        {item.carousel ? (
          <p className="px-2.5 py-2 text-muted-foreground">
            {t("msg.cardsCount", { count: item.carousel.elements?.length ?? 0 })}
          </p>
        ) : (
          (item.text || !media) && (
            <p
              className={cn("overflow-hidden whitespace-pre-wrap break-words px-2.5 py-2", !item.text && "italic text-muted-foreground")}
              style={{ display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: PREVIEW_LINES }}
            >
              {item.text || t(isQuestion ? "msg.emptyQuestion" : "msg.emptyText")}
            </p>
          )
        )}
        {media && (
          <p className="flex items-center gap-1.5 px-2.5 py-1.5 text-muted-foreground">
            <Paperclip className="h-3 w-3" />
            {item.mediaType === "file" ? t("msg.pdf") : t(`msg.${item.mediaType || "image"}`)}
          </p>
        )}
        <Options options={item.buttons} idFor={(j) => `${index}b${j}`} />
        {item.carousel?.elements?.map((card, k) => (
          <Options key={k} options={card.buttons} idFor={(j) => `${index}c${k}b${j}`} />
        ))}
      </div>
      <Options options={item.quickReplies} idFor={(j) => `${index}q${j}`} pill />
      {isQuestion && (
        <Note>
          <MessageCircleQuestion className="h-3 w-3" /> {t("msg.waitingAnswer")}
        </Note>
      )}
    </>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center justify-center gap-1.5 rounded-lg bg-violet-500/10 px-2 py-1.5 text-[11px] text-violet-500">
      {children}
    </p>
  );
}

/** Buttons inside the bubble, or quick replies under it, each with its own output. */
function Options({ options, idFor, pill }: { options?: MessageOption[]; idFor: (index: number) => string; pill?: boolean }) {
  const t = useT("builder");
  if (!options?.length) return null;
  return (
    <div className={cn("space-y-1", !pill && "px-1.5 pb-1.5")}>
      {options.map((option, j) => (
        // The negative margin brings the output to the edge of the block.
        <div key={option.id ?? j} className={cn("relative", pill ? "-mr-3 pr-3" : "-mr-[18px] pr-[18px]")}>
          <p
            className={cn(
              "flex items-center justify-center gap-1.5 truncate border border-border bg-card px-2 py-1 text-center text-xs font-medium",
              pill ? "rounded-full" : "rounded-md"
            )}
          >
            <span className="truncate">{option.title || t("msg.buttonLabel")}</span>
            {option.type === "url" && <Link2 className="h-3 w-3 shrink-0 text-blue-500" />}
          </p>
          {option.type !== "url" && (
            <Handle
              type="source"
              position={Position.Right}
              id={`opt-${option.id || idFor(j)}`}
              className={cn(dot, "!border-amber-500")}
            />
          )}
        </div>
      ))}
    </div>
  );
}
