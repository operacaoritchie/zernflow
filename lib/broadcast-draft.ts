/** Pure helpers of the broadcast draft: audience by tags, template variables, duration. */

import type { SegmentFilter } from "@/lib/broadcast-segment";
import { countPlaceholders } from "@/lib/whatsapp-templates";

/** Deliveries per minute (one every 4 seconds; the job runner takes 20 jobs per minute at most). */
export const SENDS_PER_MINUTE = 15;

export const durationMinutes = (recipients: number) => Math.ceil(recipients / SENDS_PER_MINUTE);

// ── Audience by tags ─────────────────────────────────────────────────────────

export interface TagAudience {
  include: string[];
  exclude: string[];
}

/** Anyone with at least one of `include` and none of `exclude`. */
export function tagFilter(include: string[], exclude: string[]): SegmentFilter {
  const rules = (field: string, names: string[]) => names.map((value) => ({ field, operator: "equals", value }));
  return {
    combinator: "and",
    groups: [
      { combinator: "or", rules: rules("has_tag", include) },
      ...(exclude.length ? [{ combinator: "and" as const, rules: rules("missing_tag", exclude) }] : []),
    ],
  };
}

/** The tags of a filter made by tagFilter; null for any other filter. */
export function parseTagFilter(raw: unknown): TagAudience | null {
  const f = raw as SegmentFilter | null;
  if (!f || f.combinator !== "and" || !Array.isArray(f.groups) || f.groups.length < 1 || f.groups.length > 2) return null;
  const [inc, exc] = f.groups;
  const only = (g: typeof inc | undefined, field: string, combinator: "and" | "or") =>
    !g || (Array.isArray(g.rules) && g.rules.length > 0 && g.rules.every((r) => r.field === field) && (g.combinator === combinator || g.rules.length === 1));
  if (!only(inc, "has_tag", "or") || !only(exc, "missing_tag", "and")) return null;
  return { include: inc.rules.map((r) => r.value), exclude: exc?.rules.map((r) => r.value) ?? [] };
}

// ── Template variables ───────────────────────────────────────────────────────

/** Empty source = the same text for everyone. */
export interface ParamParts {
  source: string;
  text: string;
}

export function formatParam(source: string, text: string): string {
  if (!source) return text;
  const fallback = text.replace(/[{}|]/g, "").trim();
  return fallback ? `{{${source}|${fallback}}}` : `{{${source}}}`;
}

export function parseParam(param: string): ParamParts {
  const m = /^\{\{\s*(\w+)\s*(?:\|([^{}|]*))?\}\}$/.exec(param.trim());
  return m ? { source: m[1], text: m[2] ?? "" } : { source: "", text: param };
}

/** Fills the numbered variables of a template: the header's come first, then the body's. */
export function renderTemplate(header: string | null, body: string, values: string[]): { header: string | null; body: string } {
  const fill = (text: string, offset: number) => {
    const order = Array.from(new Set(text.match(/\{\{\s*\w+\s*\}\}/g) ?? []));
    return text.replace(/\{\{\s*\w+\s*\}\}/g, (token) => values[offset + order.indexOf(token)] || token);
  };
  return { header: header ? fill(header, 0) : null, body: fill(body, countPlaceholders(header)) };
}

// ── After sending ────────────────────────────────────────────────────────────

/** Tag given to each contact the broadcast is sent to (kept with the message). */
export function sentTagOf(messageContent: unknown): string | null {
  const tag = (messageContent as { tagOnSent?: unknown } | null)?.tagOnSent;
  return typeof tag === "string" && tag.trim() ? tag.trim().slice(0, 60) : null;
}

// ── Name ─────────────────────────────────────────────────────────────────────

/** The name to save after an edit; null when there is nothing to change. */
export function newBroadcastName(typed: string, current: string): string | null {
  const name = typed.trim();
  return name && name !== current ? name : null;
}
