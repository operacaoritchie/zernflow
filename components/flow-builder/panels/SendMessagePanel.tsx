"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown, ArrowUp, Clock, Copy, FileText, Image, LayoutGrid, MessageCircle, MessageCircleQuestion, MousePointer, Plus, Type, X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import {
  DEFAULT_ANSWER_WAIT, DEFAULT_RETRIES, MAX_PAUSE_SECONDS, questionOf,
  type MessageBlock, type MessageCard, type MessageItem, type MessageOption,
} from "@/lib/flow-engine/message-block";
import { useT } from "@/lib/i18n/provider";

const inputClass =
  "w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";
const labelClass = "mb-1 block text-xs font-medium text-muted-foreground";

const newId = () => Math.random().toString(36).slice(2, 8);
const newButton = (): MessageOption => ({ id: newId(), title: "", type: "postback" });

type ContentType = "text" | "media" | "pdf" | "delay" | "question" | "carousel";

const CONTENTS: Array<{ type: ContentType; icon: LucideIcon; title: string; hint: string; create: () => MessageItem }> = [
  { type: "text", icon: Type, title: "msg.text", hint: "msg.textHint", create: () => ({ text: "" }) },
  { type: "media", icon: Image, title: "msg.mediaKind", hint: "msg.mediaKindHint", create: () => ({ mediaUrl: "", mediaType: "image" }) },
  { type: "pdf", icon: FileText, title: "msg.pdf", hint: "msg.pdfHint", create: () => ({ mediaUrl: "", mediaType: "file" }) },
  { type: "delay", icon: Clock, title: "msg.pause", hint: "msg.pauseHint", create: () => ({ kind: "delay", seconds: 3 }) },
  { type: "question", icon: MessageCircleQuestion, title: "msg.question", hint: "msg.questionHint", create: () => ({ kind: "question", text: "", ...DEFAULT_ANSWER_WAIT }) },
  { type: "carousel", icon: LayoutGrid, title: "msg.carousel", hint: "msg.carouselHint", create: () => ({ carousel: { elements: [{ title: "" }] } }) },
];

function contentType(item: MessageItem): ContentType {
  if (item.kind) return item.kind;
  if (item.carousel) return "carousel";
  if (item.mediaType === "file") return "pdf";
  return item.mediaUrl !== undefined || item.imageUrl ? "media" : "text";
}

interface SendMessagePanelProps {
  data: Record<string, unknown>;
  onChange: (data: Record<string, unknown>) => void;
  availableVariables?: string[];
}

export function SendMessagePanel({ data, onChange, availableVariables = [] }: SendMessagePanelProps) {
  const t = useT("builder");
  const block = data as MessageBlock;
  const items = block.messages ?? [];
  const hasQuestion = !!questionOf(block);
  // The question closes the block, so everything else is added before it.
  const save = (messages: MessageItem[]) =>
    onChange({ ...data, messages: [...messages.filter((m) => m.kind !== "question"), ...messages.filter((m) => m.kind === "question")] });

  const move = (from: number, to: number) => {
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    save(next);
  };
  // A copied button needs an output of its own.
  const copy = (item: MessageItem): MessageItem => ({
    ...item,
    buttons: item.buttons?.map((b) => ({ ...b, id: newId() })),
    quickReplies: item.quickReplies?.map((q) => ({ ...q, id: newId() })),
    ...(item.carousel && {
      carousel: { elements: item.carousel.elements.map((c) => ({ ...c, buttons: c.buttons?.map((b) => ({ ...b, id: newId() })) })) },
    }),
  });
  const last = items.length - (hasQuestion ? 2 : 1);

  return (
    <div className="space-y-4">
      {items.map((item, i) => {
        const { icon: Icon, title } = CONTENTS.find((c) => c.type === contentType(item))!;
        const isQuestion = item.kind === "question";
        return (
          <div key={i} className="rounded-lg border border-border bg-card">
            <div className="flex items-center gap-1 border-b border-border px-3 py-1.5">
              <Icon className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="flex-1 text-xs font-semibold text-muted-foreground">{t(title)}</span>
              {!isQuestion && (
                <>
                  <IconButton icon={ArrowUp} label={t("msg.up")} disabled={i === 0} onClick={() => move(i, i - 1)} />
                  <IconButton icon={ArrowDown} label={t("msg.down")} disabled={i >= last} onClick={() => move(i, i + 1)} />
                  <IconButton icon={Copy} label={t("msg.duplicate")} onClick={() => save([...items.slice(0, i + 1), copy(item), ...items.slice(i + 1)])} />
                </>
              )}
              <IconButton icon={X} label={t("deleteNode")} onClick={() => save(items.filter((_, k) => k !== i))} />
            </div>
            <div className="space-y-4 p-3">
              <ContentEditor
                item={item}
                onChange={(updated) => save(items.map((m, k) => (k === i ? updated : m)))}
                variables={availableVariables}
              />
            </div>
          </div>
        );
      })}

      <div>
        <p className="mb-2 text-xs font-semibold text-foreground">{t("msg.addContent")}</p>
        <div className="space-y-1.5">
          {CONTENTS.filter((c) => c.type !== "question" || !hasQuestion).map(({ type, icon: Icon, title, hint, create }) => (
            <button
              key={type}
              type="button"
              onClick={() => save([...items, create()])}
              className="flex w-full items-center gap-3 rounded-lg border border-dashed border-border px-3 py-2 text-left transition-colors hover:border-blue-400 hover:bg-blue-500/100/10"
            >
              <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span>
                <span className="block text-sm font-medium text-foreground">{t(title)}</span>
                <span className="block text-[11px] text-muted-foreground">{t(hint)}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-border bg-muted p-3">
        <p className="text-xs font-medium text-muted-foreground">{t("msg.platformNotes")}</p>
        <ul className="mt-1.5 space-y-1 text-[11px] text-muted-foreground">
          {["firstDm", "note1", "note4", "note5"].map((note) => (
            <li key={note}>{t(`msg.${note}`)}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function IconButton({ icon: Icon, label, onClick, disabled }: { icon: LucideIcon; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="rounded p-1 text-muted-foreground/60 hover:bg-muted hover:text-foreground disabled:opacity-30"
    >
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}

function ContentEditor({ item, onChange, variables }: { item: MessageItem; onChange: (item: MessageItem) => void; variables: string[] }) {
  const t = useT("builder");
  switch (contentType(item)) {
    case "delay":
      return (
        <div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={MAX_PAUSE_SECONDS}
              value={item.seconds ?? ""}
              onChange={(e) => onChange({ ...item, seconds: e.target.value === "" ? undefined : Number(e.target.value) })}
              onBlur={() => onChange({ ...item, seconds: Math.min(Math.max(Math.round(item.seconds || 1), 1), MAX_PAUSE_SECONDS) })}
              aria-label={t("msg.pause")}
              className={cn(inputClass, "!w-20")}
            />
            <span className="text-sm text-muted-foreground">{t("msg.seconds")}</span>
          </div>
          <p className="mt-1.5 text-[11px] text-muted-foreground">{t("msg.pauseMax", { max: MAX_PAUSE_SECONDS })}</p>
        </div>
      );
    case "carousel":
      return <CarouselEditor carousel={item.carousel!} onChange={(carousel) => onChange({ ...item, carousel })} />;
    case "question":
      return <QuestionEditor item={item} onChange={onChange} variables={variables} />;
    case "text":
      return (
        <>
          <TextField value={item.text ?? ""} onChange={(text) => onChange({ ...item, text })} variables={variables} />
          <OptionsEditor item={item} onChange={onChange} />
        </>
      );
    default:
      return <MediaEditor item={item} onChange={onChange} variables={variables} />;
  }
}

function TextField({ value, onChange, variables, placeholder }: { value: string; onChange: (text: string) => void; variables: string[]; placeholder?: string }) {
  const t = useT("builder");
  const ref = useRef<HTMLTextAreaElement | null>(null);

  const insert = (variable: string) => {
    const token = `{{${variable}}}`;
    const textarea = ref.current;
    const caret = textarea?.selectionStart ?? value.length;
    onChange(value.slice(0, caret) + token + value.slice(caret));
    // Restore focus and place the caret after the inserted token
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(caret + token.length, caret + token.length);
    });
  };

  return (
    <div>
      <textarea
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ?? t("msg.textPlaceholder")}
        rows={Math.min(Math.max(value.split("\n").reduce((n, line) => n + Math.ceil((line.length + 1) / 34), 1), 3), 12)}
        className={cn(inputClass, "resize-y")}
      />
      <VariablePicker variables={variables} onInsert={insert} />
    </div>
  );
}

function MediaEditor({ item, onChange, variables }: { item: MessageItem; onChange: (item: MessageItem) => void; variables: string[] }) {
  const t = useT("builder");
  const isFile = item.mediaType === "file";
  return (
    <>
      <div>
        <label className={labelClass}>{t("msg.mediaUrl")}</label>
        <div className="flex gap-2">
          {!isFile && (
            <select
              value={item.mediaType || "image"}
              onChange={(e) => onChange({ ...item, mediaType: e.target.value as MessageItem["mediaType"] })}
              className={cn(inputClass, "!w-auto !px-2")}
            >
              {["image", "video", "audio"].map((type) => (
                <option key={type} value={type}>
                  {t(`msg.${type}`)}
                </option>
              ))}
            </select>
          )}
          <input
            type="url"
            value={item.mediaUrl ?? item.imageUrl ?? ""}
            // Clears the older image-only field so the two don't diverge.
            onChange={(e) => onChange({ ...item, mediaUrl: e.target.value, mediaType: item.mediaType || "image", imageUrl: undefined })}
            placeholder={isFile ? "https://example.com/guia.pdf" : "https://example.com/foto.jpg"}
            className={inputClass}
          />
        </div>
      </div>
      <TextField value={item.text ?? ""} onChange={(text) => onChange({ ...item, text })} variables={variables} />
      {/* Flows made before buttons and media were apart keep both. */}
      {(item.buttons || item.quickReplies) && <OptionsEditor item={item} onChange={onChange} />}
    </>
  );
}

function QuestionEditor({ item, onChange, variables }: { item: MessageItem; onChange: (item: MessageItem) => void; variables: string[] }) {
  const t = useT("builder");
  const [fields, setFields] = useState<Array<{ slug: string; name: string; type: string }>>([]);
  useEffect(() => {
    let alive = true;
    createClient()
      .from("custom_field_definitions")
      .select("slug, name, type")
      .order("name", { ascending: true })
      .then(({ data: rows }) => alive && setFields(rows ?? []));
    return () => {
      alive = false;
    };
  }, []);

  const field = fields.find((f) => f.slug === item.fieldSlug);
  const checked = !!item.fieldSlug && ["phone", "cpf", "email", "number", "url"].includes(field?.type ?? "");

  return (
    <>
      <p className="text-[11px] text-muted-foreground">{t("msg.questionLast")}</p>
      <TextField value={item.text ?? ""} onChange={(text) => onChange({ ...item, text })} variables={variables} placeholder={t("msg.emptyQuestion")} />
      <OptionsEditor item={item} onChange={onChange} quickRepliesOnly />
      <div>
        <label className={labelClass}>{t("msg.saveIn")}</label>
        <select
          value={item.fieldSlug ?? ""}
          onChange={(e) => onChange({ ...item, fieldSlug: e.target.value || undefined })}
          className={inputClass}
        >
          <option value="">{t("msg.dontSave")}</option>
          {/* Keeps a saved choice visible even if the field was removed. */}
          {item.fieldSlug && !field && <option value={item.fieldSlug}>{item.fieldSlug}</option>}
          {fields.map((f) => (
            <option key={f.slug} value={f.slug}>
              {f.name}
            </option>
          ))}
        </select>
        {checked && <p className="mt-1 text-[11px] text-muted-foreground">{t("msg.fieldType")}</p>}
      </div>
      {checked && (
        <div className="flex gap-2">
          <div className="flex-1">
            <label className={labelClass}>{t("msg.retryText")}</label>
            <textarea
              value={item.retryText ?? ""}
              onChange={(e) => onChange({ ...item, retryText: e.target.value || undefined })}
              placeholder={t("msg.retryPlaceholder")}
              rows={3}
              className={cn(inputClass, "resize-y")}
            />
          </div>
          <div className="w-20">
            <label className={labelClass}>{t("msg.retries")}</label>
            <input
              type="number"
              min={0}
              max={5}
              value={item.maxRetries ?? DEFAULT_RETRIES}
              onChange={(e) => onChange({ ...item, maxRetries: Math.min(Math.max(Number(e.target.value) || 0, 0), 5) })}
              className={inputClass}
            />
          </div>
        </div>
      )}
      <div>
        <label className={labelClass}>{t("msg.tagOnAnswer")}</label>
        <input
          type="text"
          value={item.tagName ?? ""}
          onChange={(e) => onChange({ ...item, tagName: e.target.value || undefined })}
          placeholder={t("msg.tagPlaceholder")}
          className={inputClass}
        />
      </div>
      <div>
        <label className={labelClass}>{t("msg.waitFor")}</label>
        <div className="flex gap-2">
          <input
            type="number"
            min={1}
            value={item.timeout ?? DEFAULT_ANSWER_WAIT.timeout}
            onChange={(e) => onChange({ ...item, timeout: Math.max(Number(e.target.value) || 1, 1) })}
            className={cn(inputClass, "!w-20")}
          />
          <select
            value={item.timeoutUnit ?? DEFAULT_ANSWER_WAIT.timeoutUnit}
            onChange={(e) => onChange({ ...item, timeoutUnit: e.target.value as MessageItem["timeoutUnit"] })}
            className={inputClass}
          >
            {["minutes", "hours", "days"].map((unit) => (
              <option key={unit} value={unit}>
                {t(`units.${unit}`)}
              </option>
            ))}
          </select>
        </div>
      </div>
    </>
  );
}

/** Buttons or quick replies: Meta takes one kind per message, so choosing one hides the other. */
function OptionsEditor({ item, onChange, quickRepliesOnly }: { item: MessageItem; onChange: (item: MessageItem) => void; quickRepliesOnly?: boolean }) {
  const t = useT("builder");
  const tc = useT("common");
  const buttons = item.buttons ?? [];
  const replies = item.quickReplies ?? [];
  const setButtons = (next: MessageOption[]) => onChange({ ...item, buttons: next.length > 0 ? next : undefined });
  const setReplies = (next: MessageOption[]) => onChange({ ...item, quickReplies: next.length > 0 ? next : undefined });

  const heading = (icon: LucideIcon, label: string, add: (() => void) | undefined) => {
    const Icon = icon;
    return (
      <div className="mb-1.5 flex items-center gap-1.5">
        <Icon className="h-3 w-3 text-muted-foreground/60" />
        <span className="flex-1 text-xs font-medium text-muted-foreground">{label}</span>
        {add && (
          <button type="button" onClick={add} className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-blue-500 hover:bg-blue-500/100/10">
            <Plus className="h-3 w-3" />
            {tc("add")}
          </button>
        )}
      </div>
    );
  };

  return (
    <>
      {!quickRepliesOnly && (replies.length === 0 || buttons.length > 0) && (
        <div>
          {heading(MousePointer, t("msg.buttonsCount", { count: buttons.length }), buttons.length < 3 ? () => setButtons([...buttons, newButton()]) : undefined)}
          {buttons.map((button, i) => (
            <ButtonEditor
              key={button.id ?? i}
              button={button}
              onChange={(b) => setButtons(buttons.map((old, k) => (k === i ? b : old)))}
              onRemove={() => setButtons(buttons.filter((_, k) => k !== i))}
            />
          ))}
        </div>
      )}
      {(buttons.length === 0 || replies.length > 0) && (
        <div>
          {heading(MessageCircle, t("msg.quickReplies"), replies.length < 13 ? () => setReplies([...replies, { id: newId(), title: "" }]) : undefined)}
          {replies.map((reply, i) => (
            <div key={reply.id ?? i} className="mb-1.5 flex items-center gap-1.5">
              <input
                type="text"
                value={reply.title}
                maxLength={20}
                onChange={(e) => setReplies(replies.map((old, k) => (k === i ? { ...reply, title: e.target.value } : old)))}
                placeholder={t("msg.label")}
                className={cn(inputClass, "!py-1.5 !text-xs")}
              />
              <IconButton icon={X} label={t("deleteNode")} onClick={() => setReplies(replies.filter((_, k) => k !== i))} />
            </div>
          ))}
        </div>
      )}
      {(replies.length > 0 || buttons.some((b) => b.type !== "url")) && (
        <p className="text-[11px] text-muted-foreground">{t("msg.connectHint")}</p>
      )}
    </>
  );
}

function ButtonEditor({ button, onChange, onRemove }: { button: MessageOption; onChange: (button: MessageOption) => void; onRemove: () => void }) {
  const t = useT("builder");
  const isLink = button.type === "url";
  return (
    <div className="mb-1.5 space-y-1.5 rounded-lg border border-border bg-muted p-2">
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={button.title}
          maxLength={20}
          onChange={(e) => onChange({ ...button, title: e.target.value })}
          placeholder={t("msg.buttonLabel")}
          className={cn(inputClass, "!py-1.5 !text-xs")}
        />
        <IconButton icon={X} label={t("deleteNode")} onClick={onRemove} />
      </div>
      <select
        value={isLink ? "url" : "postback"}
        onChange={(e) =>
          onChange(
            e.target.value === "url"
              ? { id: button.id, title: button.title, type: "url", url: button.url ?? "" }
              : { id: button.id, title: button.title, type: "postback" }
          )
        }
        className={cn(inputClass, "!py-1.5 !text-xs")}
      >
        <option value="postback">{t("msg.goOn")}</option>
        <option value="url">{t("msg.openLink")}</option>
      </select>
      {isLink && (
        <input
          type="url"
          value={button.url ?? ""}
          onChange={(e) => onChange({ ...button, url: e.target.value })}
          placeholder="https://..."
          className={cn(inputClass, "!py-1.5 !text-xs")}
        />
      )}
      {/* A payload typed before buttons had outputs still starts a "button click" trigger. */}
      {!isLink && button.payload && (
        <input
          type="text"
          value={button.payload}
          onChange={(e) => onChange({ ...button, payload: e.target.value || undefined })}
          aria-label={t("msg.payloadValue")}
          className={cn(inputClass, "!py-1.5 !text-xs")}
        />
      )}
    </div>
  );
}

function VariablePicker({
  variables,
  onInsert,
}: {
  variables: string[];
  onInsert: (variable: string) => void;
}) {
  return (
    <div className="mt-1.5">
      <div className="mt-1 flex flex-wrap gap-1.5">
        {variables.map((variable) => (
          <button
            key={variable}
            type="button"
            onClick={() => onInsert(variable)}
            className="rounded px-1.5 py-0.5 font-mono text-[11px] font-medium text-blue-500 hover:bg-blue-500/10"
          >
            {`{{${variable}}}`}
          </button>
        ))}
      </div>
    </div>
  );
}

function CarouselEditor({
  carousel,
  onChange,
}: {
  carousel: { elements: MessageCard[] };
  onChange: (c: { elements: MessageCard[] }) => void;
}) {
  const elements = carousel.elements || [];
  const t = useT("builder");

  const addCard = useCallback(() => {
    onChange({
      elements: [...elements, { title: "", subtitle: "", imageUrl: "" }],
    });
  }, [elements, onChange]);

  const updateCard = useCallback(
    (i: number, updated: MessageCard) => {
      const els = [...elements];
      els[i] = updated;
      onChange({ elements: els });
    },
    [elements, onChange]
  );

  const removeCard = useCallback(
    (i: number) => {
      onChange({ elements: elements.filter((_, idx) => idx !== i) });
    },
    [elements, onChange]
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <LayoutGrid className="h-3 w-3 text-muted-foreground/60" />
          <label className="text-xs font-medium text-muted-foreground">
            {t("msg.cards", { count: elements.length })}
          </label>
        </div>
        <button
          type="button"
          onClick={addCard}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-blue-500 hover:bg-blue-500/10"
        >
          <Plus className="h-3 w-3" />
          {t("msg.addCard")}
        </button>
      </div>

      {elements.map((el, i) => (
        <CarouselCardEditor
          key={i}
          index={i}
          element={el}
          onChange={(updated) => updateCard(i, updated)}
          onRemove={() => removeCard(i)}
          canRemove={elements.length > 1}
        />
      ))}

      {elements.length === 0 && (
        <p className="text-center text-xs text-muted-foreground">
          {t("msg.addOneCard")}
        </p>
      )}
    </div>
  );
}

function CarouselCardEditor({
  index,
  element,
  onChange,
  onRemove,
  canRemove,
}: {
  index: number;
  element: MessageCard;
  onChange: (el: MessageCard) => void;
  onRemove: () => void;
  canRemove: boolean;
}) {
  const buttons = element.buttons || [];
  const t = useT("builder");
  const tc = useT("common");

  const addButton = useCallback(() => {
    if (buttons.length >= 3) return;
    onChange({
      ...element,
      buttons: [...buttons, newButton()],
    });
  }, [element, buttons, onChange]);

  const updateButton = useCallback(
    (i: number, updated: MessageOption) => {
      const btns = [...buttons];
      btns[i] = updated;
      onChange({ ...element, buttons: btns });
    },
    [element, buttons, onChange]
  );

  const removeButton = useCallback(
    (i: number) => {
      const btns = buttons.filter((_, idx) => idx !== i);
      onChange({ ...element, buttons: btns.length > 0 ? btns : undefined });
    },
    [element, buttons, onChange]
  );

  return (
    <div className="rounded-lg border border-border bg-muted p-2.5">
      {/* Card header */}
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11px] font-semibold text-muted-foreground">
          {t("msg.cardNumbered", { n: index + 1 })}
        </span>
        {canRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="rounded p-0.5 text-muted-foreground/60 hover:bg-accent hover:text-muted-foreground"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>

      <div className="space-y-2">
        {/* Image URL */}
        <div>
          <div className="mb-1 flex items-center gap-1">
            <Image className="h-2.5 w-2.5 text-muted-foreground/60" />
            <label className="text-[11px] font-medium text-muted-foreground">{t("msg.imageUrl")}</label>
          </div>
          <input
            type="url"
            value={element.imageUrl || ""}
            onChange={(e) =>
              onChange({ ...element, imageUrl: e.target.value || undefined })
            }
            placeholder="https://example.com/image.png"
            className="w-full rounded border border-border bg-card px-2 py-1.5 text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        {/* Title */}
        <div>
          <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
            {t("msg.title")}
          </label>
          <input
            type="text"
            value={element.title}
            onChange={(e) => onChange({ ...element, title: e.target.value })}
            placeholder={t("msg.titlePlaceholder")}
            maxLength={80}
            className="w-full rounded border border-border bg-card px-2 py-1.5 text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        {/* Subtitle */}
        <div>
          <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
            {t("msg.subtitle")}
          </label>
          <input
            type="text"
            value={element.subtitle || ""}
            onChange={(e) =>
              onChange({ ...element, subtitle: e.target.value || undefined })
            }
            placeholder={t("msg.subtitlePlaceholder")}
            className="w-full rounded border border-border bg-card px-2 py-1.5 text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        {/* Buttons */}
        <div>
          <div className="mb-1 flex items-center justify-between">
            <div className="flex items-center gap-1">
              <MousePointer className="h-2.5 w-2.5 text-muted-foreground/60" />
              <label className="text-[11px] font-medium text-muted-foreground">
                {t("msg.buttonsCount", { count: buttons.length })}
              </label>
            </div>
            {buttons.length < 3 && (
              <button
                type="button"
                onClick={addButton}
                className="flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium text-blue-500 hover:bg-blue-500/10"
              >
                <Plus className="h-2.5 w-2.5" />
                {tc("add")}
              </button>
            )}
          </div>
          {buttons.map((btn, i) => (
            <ButtonEditor key={btn.id ?? i} button={btn} onChange={(b) => updateButton(i, b)} onRemove={() => removeButton(i)} />
          ))}
        </div>
      </div>
    </div>
  );
}
