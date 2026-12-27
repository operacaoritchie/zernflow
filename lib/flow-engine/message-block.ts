/**
 * A Send Message block holds a list of contents: text, media, a pause, and at
 * most one question, always the last. Each button and quick reply (links aside)
 * is an option with an output of its own in the editor.
 */

export interface MessageOption {
  /** Names the output, so it survives reordering. Assigned by the editor. */
  id?: string;
  title: string;
  type?: "postback" | "url";
  payload?: string;
  url?: string;
}

export interface MessageCard {
  imageUrl?: string;
  title: string;
  subtitle?: string;
  buttons?: MessageOption[];
}

export interface MessageItem {
  /** Absent: a message (text, media, carousel). */
  kind?: "delay" | "question";
  text?: string;
  /** Older, image-only form of mediaUrl. */
  imageUrl?: string;
  mediaUrl?: string;
  mediaType?: "image" | "video" | "audio" | "file";
  buttons?: MessageOption[];
  quickReplies?: MessageOption[];
  carousel?: { elements: MessageCard[] };
  /** delay */
  seconds?: number;
  /** question: where the answer goes, what to say when it is not valid, how long to wait. */
  fieldSlug?: string;
  tagName?: string;
  retryText?: string;
  maxRetries?: number;
  timeout?: number;
  timeoutUnit?: "minutes" | "hours" | "days";
}

export interface MessageBlock {
  messages?: MessageItem[];
}

export interface Option {
  handle: string;
  title: string;
  payload?: string;
  /** Position in its own list, as shown where buttons turn into numbered text. */
  number: number;
}

/** Longest pause inside a block: the message is sent within one server run. Longer ones use the Delay block. */
export const MAX_PAUSE_SECONDS = 15;
export const DEFAULT_RETRIES = 2;
export const DEFAULT_ANSWER_WAIT = { timeout: 24, timeoutUnit: "hours" } as const;

const PREFIX = "opt-";
export const isOptionHandle = (handle: string | null | undefined) => !!handle?.startsWith(PREFIX);

export const isPause = (item: MessageItem) => item.kind === "delay";
export const questionOf = (block: MessageBlock) => block.messages?.find((m) => m.kind === "question");
export const pauseMs = (item: MessageItem) =>
  Math.min(Math.max(Number(item.seconds) || 0, 0), MAX_PAUSE_SECONDS) * 1000;

/** Rewrites every button and quick reply; `fallbackId` names those without an id by where they are. */
function mapOptions<B extends MessageBlock>(
  block: B,
  change: (option: MessageOption, fallbackId: string, index: number) => MessageOption
): B {
  if (!Array.isArray(block.messages)) return block;
  return {
    ...block,
    messages: block.messages.map((item, i) => ({
      ...item,
      ...(item.buttons && { buttons: item.buttons.map((o, j) => change(o, `${i}b${j}`, j)) }),
      ...(item.quickReplies && { quickReplies: item.quickReplies.map((o, j) => change(o, `${i}q${j}`, j)) }),
      ...(item.carousel && {
        carousel: {
          ...item.carousel,
          elements: (item.carousel.elements ?? []).map((card, k) => ({
            ...card,
            ...(card.buttons && { buttons: card.buttons.map((o, j) => change(o, `${i}c${k}b${j}`, j)) }),
          })),
        },
      }),
    })),
  };
}

export function withOptionIds<B extends MessageBlock>(block: B): B {
  return mapOptions(block, (option, fallbackId) => (option.id ? option : { ...option, id: fallbackId }));
}

export function optionsOf(block: MessageBlock): Option[] {
  const options: Option[] = [];
  mapOptions(block, (option, fallbackId, index) => {
    if (option.type !== "url") {
      options.push({ handle: PREFIX + (option.id || fallbackId), title: option.title, payload: option.payload, number: index + 1 });
    }
    return option;
  });
  return options;
}

/**
 * What a tap sends back: enough to find the output it belongs to, even days
 * later. The prefix differs from Zerncrm's ("zf:"), which gets the same events.
 */
export const optionPayload = (flowId: string, nodeId: string, handle: string) => `znf:${flowId}:${nodeId}:${handle}`;

/** The payload of a tap in Zernio's message metadata: WhatsApp sends it as interactiveId. */
export function tapPayload(metadata: Record<string, unknown> | null | undefined): string | undefined {
  const found = ["postbackPayload", "quickReplyPayload", "callbackData", "interactiveId"]
    .map((key) => metadata?.[key])
    .find((value) => typeof value === "string" && value);
  return found as string | undefined;
}

export function parseOptionPayload(payload: string | null | undefined) {
  const match = /^znf:([^:]+):(.+):(opt-[^:]+)$/.exec(payload ?? "");
  return match ? { flowId: match[1], nodeId: match[2], handle: match[3] } : null;
}

/** Puts that payload on every option that leads somewhere, or that has none of its own. */
export function withPayloads<B extends MessageBlock>(
  block: B,
  flowId: string,
  nodeId: string,
  leadsSomewhere: (handle: string) => boolean
): B {
  return mapOptions(block, (option, fallbackId) => {
    const handle = PREFIX + (option.id || fallbackId);
    if (option.type === "url" || (option.payload && !leadsSomewhere(handle))) return option;
    return { ...option, payload: optionPayload(flowId, nodeId, handle) };
  });
}

/** The option a message chooses: by tap, by its title, or by its number. */
export function findOption(
  block: MessageBlock,
  nodeId: string,
  message: { payload?: string; text?: string }
): Option | undefined {
  const options = optionsOf(block);
  const tap = parseOptionPayload(message.payload);
  if (tap) return tap.nodeId === nodeId ? options.find((o) => o.handle === tap.handle) : undefined;
  if (message.payload) {
    const own = options.find((o) => o.payload === message.payload);
    if (own) return own;
  }
  const text = message.text?.trim().toLowerCase();
  if (!text) return undefined;
  return (
    options.find((o) => o.title.trim().toLowerCase() === text) ??
    // The last list is the one on screen when the person answers with a number.
    options.findLast((o) => String(o.number) === text)
  );
}
