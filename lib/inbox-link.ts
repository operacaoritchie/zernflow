/** Links that open the inbox on one conversation (used by the Início panel). */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function conversationHref(conversationId: string): string {
  return `/dashboard/inbox?conversation=${conversationId}`;
}

/** The `?conversation=` value when it is a valid id; anything else is ignored. */
export function parseConversationParam(value: string | string[] | undefined): string | null {
  const v = Array.isArray(value) ? value[0] : value;
  return typeof v === "string" && UUID_RE.test(v) ? v : null;
}

/** The inbox lists the most recent conversations; one asked for by link is added on top when it is older than those. */
export function withRequested<T extends { id: string }>(recent: T[], requested: T | null): T[] {
  if (!requested || recent.some((c) => c.id === requested.id)) return recent;
  return [requested, ...recent];
}
