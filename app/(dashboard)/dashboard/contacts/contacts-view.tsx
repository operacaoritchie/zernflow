"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Search,
  Users,
  Mail,
  Calendar,
  CheckCircle,
  XCircle,
  Filter,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Upload,
  Loader2,
  Phone,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ExportDialog } from "@/components/contacts/export-dialog";
import { ImportDialog, type ImportField } from "@/components/contacts/import-dialog";
import {
  SegmentBuilder,
  createEmptyFilter,
  type SegmentFilter,
} from "@/components/segment-builder";
import type { Database } from "@/lib/types/database";
import { useT, useFormatter } from "@/lib/i18n/provider";
import type { Formatter, Translator } from "@/lib/i18n/translator";
import type { LeadFilter } from "@/lib/dashboard/metrics";

const LEAD_LABEL: Record<LeadFilter, string> = { all: "all", today: "today", "7d": "d7", "30d": "d30" };

type Tag = Database["public"]["Tables"]["tags"]["Row"];
type ContactWithTags = Database["public"]["Tables"]["contacts"]["Row"] & {
  contact_tags: {
    tag_id: string;
    tags: Tag | null;
  }[];
};

function formatDate(dateStr: string | null, t: Translator, format: Formatter): string {
  if (!dateStr) return t("never");
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return t("today");
  if (diffDays === 1) return t("yesterday");
  if (diffDays < 7) return format.relative(-diffDays, "day");
  return format.date(date, { month: "short", day: "numeric" });
}

export function ContactsView({
  contacts,
  tags,
  workspaceId,
  canExport = false,
  importFields = [],
  page,
  pageSize,
  filteredCount,
  totalCount,
  initialSearch,
  selectedTagId,
  leadFilter = null,
  leadsHidden = 0,
}: {
  contacts: ContactWithTags[];
  tags: Tag[];
  workspaceId: string;
  /** Owners and admins: may export and import contacts. */
  canExport?: boolean;
  /** Custom fields a list column can be saved to. */
  importFields?: ImportField[];
  page: number;
  pageSize: number;
  filteredCount: number;
  totalCount: number;
  initialSearch: string;
  selectedTagId: string | null;
  /** Only people who left a phone: all of them, or those of one Início period. */
  leadFilter?: LeadFilter | null;
  /** Leads beyond the most recent ones the filter can list. */
  leadsHidden?: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const [search, setSearch] = useState(initialSearch);
  const t = useT("contacts");
  const tb = useT("builder");
  const tc = useT("common");
  const format = useFormatter();
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [showSegmentBuilder, setShowSegmentBuilder] = useState(false);
  const [segmentFilter, setSegmentFilter] = useState<SegmentFilter>(
    createEmptyFilter()
  );

  const lastPage = Math.max(1, Math.ceil(filteredCount / pageSize));
  const firstRow = filteredCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastRow = Math.min(page * pageSize, filteredCount);

  function navigate(next: { page?: number; q?: string; tag?: string | null; lead?: LeadFilter | null }) {
    const params = new URLSearchParams();
    const q = next.q ?? search;
    const tag = next.tag === undefined ? selectedTagId : next.tag;
    const lead = next.lead === undefined ? leadFilter : next.lead;
    const p = next.page ?? 1;
    if (q.trim()) params.set("q", q.trim());
    if (tag) params.set("tag", tag);
    if (lead) params.set("lead", lead);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    startTransition(() => {
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    });
  }

  // Debounced search: wait until typing stops before asking the server.
  useEffect(() => {
    if (search.trim() === initialSearch.trim()) return;
    const id = setTimeout(() => navigate({ q: search, page: 1 }), 350);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const filtered = contacts;

  return (
    <div className="flex h-full flex-col">
      <ExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        tagName={tags.find((tg) => tg.id === selectedTagId)?.name ?? null}
        search={search}
      />
      {importOpen && (
        <ImportDialog
          fields={importFields}
          tagNames={tags.map((tg) => tg.name)}
          onClose={() => setImportOpen(false)}
          onDone={(tag) => {
            setImportOpen(false);
            if (tag) router.push(`${pathname}?tag=${tag}`);
            router.refresh();
          }}
        />
      )}
      {/* Header */}
      <div className="border-b border-border px-4 py-4 sm:px-8 sm:py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold sm:text-2xl">{t("title")}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("countInWorkspace", { count: totalCount })}
            </p>
          </div>
          {canExport && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setExportOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-input px-3 py-2 text-sm font-semibold hover:bg-accent"
              >
                <Download className="h-4 w-4" />
                {t("exportButton")}
              </button>
              <button
                onClick={() => setImportOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90"
              >
                <Upload className="h-4 w-4" />
                {t("importButton")}
              </button>
            </div>
          )}
        </div>

        {/* Search and filters */}
        <div className="mt-4 flex items-center gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              placeholder={t("searchPlaceholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-input bg-background py-2 pl-9 pr-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <button
            onClick={() => setShowSegmentBuilder(!showSegmentBuilder)}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
              showSegmentBuilder
                ? "border-primary bg-primary/10 text-primary"
                : "border-input text-muted-foreground hover:bg-accent hover:text-foreground"
            )}
          >
            <Filter className="h-4 w-4" />
            {t("segment")}
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 transition-transform",
                showSegmentBuilder && "rotate-180"
              )}
            />
          </button>
        </div>

        {/* Segment builder */}
        {showSegmentBuilder && (
          <div className="mt-4">
            <SegmentBuilder
              value={segmentFilter}
              onChange={setSegmentFilter}
              workspaceId={workspaceId}
            />
          </div>
        )}

        {/* Lead filter: people who left a phone (same rule as the Início panel) */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={leadFilter !== null}
            onClick={() => navigate({ lead: leadFilter ? null : "all", page: 1 })}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
              leadFilter ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-accent"
            )}
          >
            <Phone className="h-3 w-3" aria-hidden />
            {t(`leadFilter.${LEAD_LABEL[leadFilter ?? "all"]}`)}
            {leadFilter && <X className="h-3 w-3" aria-hidden />}
            {leadFilter && <span className="sr-only">{t("leadFilter.clear")}</span>}
          </button>
          {leadFilter && leadsHidden > 0 && (
            <span className="text-xs text-muted-foreground">{t("leadFilter.truncated", { count: leadsHidden })}</span>
          )}
        </div>

        {/* Tag pills */}
        {tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            <button
              onClick={() => navigate({ tag: null, page: 1 })}
              className={cn(
                "rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                selectedTagId === null
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:bg-accent"
              )}
            >
              {t("all")}
            </button>
            {tags.map((tag) => (
              <button
                key={tag.id}
                onClick={() =>
                  navigate({ tag: tag.id === selectedTagId ? null : tag.id, page: 1 })
                }
                className={cn(
                  "rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                  selectedTagId === tag.id
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:bg-accent"
                )}
                style={
                  tag.color && selectedTagId !== tag.id
                    ? {
                        backgroundColor: `${tag.color}20`,
                        color: tag.color,
                      }
                    : undefined
                }
              >
                {tag.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Table */}
      <div className={cn("flex-1 overflow-auto transition-opacity", isPending && "opacity-60")}>
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20">
            <Users className="h-10 w-10 text-muted-foreground/40" />
            <p className="mt-3 text-sm font-medium text-muted-foreground">
              {t("noneFound")}
            </p>
            <p className="mt-1 text-xs text-muted-foreground/70">
              {t("autoCreated")}
            </p>
          </div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-border bg-muted/50 text-left">
                <th className="px-4 py-3 text-xs sm:px-8 font-medium uppercase text-muted-foreground">
                  {t("name")}
                </th>
                <th className="hidden px-4 py-3 text-xs font-medium uppercase text-muted-foreground md:table-cell">
                  {t("email")}
                </th>
                <th className="hidden px-4 py-3 text-xs font-medium uppercase text-muted-foreground md:table-cell">
                  {t("lastInteraction")}
                </th>
                <th className="px-4 py-3 text-xs font-medium uppercase text-muted-foreground">
                  {t("tags")}
                </th>
                <th className="hidden px-4 py-3 text-xs font-medium uppercase text-muted-foreground md:table-cell">
                  {t("subscribedCol")}
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((contact) => {
                const contactTags = contact.contact_tags
                  .map((ct) => ct.tags)
                  .filter(Boolean) as Tag[];

                return (
                  <tr
                    key={contact.id}
                    className="border-b border-border transition-colors hover:bg-accent/50"
                  >
                    <td className="px-4 py-3 sm:px-8">
                      <Link
                        href={`/dashboard/contacts/${contact.id}`}
                        className="flex items-center gap-3"
                      >
                        <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">
                          {contact.avatar_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={contact.avatar_url}
                              alt={contact.display_name || t("contact")}
                              className="h-8 w-8 rounded-full object-cover"
                            />
                          ) : (
                            contact.display_name?.[0]?.toUpperCase() ?? "?"
                          )}
                        </div>
                        <span className="text-sm font-medium hover:underline">
                          {contact.display_name ?? tc("unknown")}
                        </span>
                      </Link>
                    </td>
                    <td className="hidden px-4 py-3 md:table-cell">
                      {contact.email ? (
                        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                          <Mail className="h-3 w-3" />
                          {contact.email}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground/50">
                          {t("noEmail")}
                        </span>
                      )}
                    </td>
                    <td className="hidden px-4 py-3 md:table-cell">
                      <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                        <Calendar className="h-3 w-3" />
                        {formatDate(contact.last_interaction_at, t, format)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {contactTags.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {contactTags.slice(0, 3).map((tag) => (
                            <span
                              key={tag.id}
                              className="inline-flex rounded-full border border-border px-2 py-0.5 text-[10px] font-medium"
                              style={
                                tag.color
                                  ? {
                                      backgroundColor: `${tag.color}20`,
                                      borderColor: `${tag.color}40`,
                                      color: tag.color,
                                    }
                                  : undefined
                              }
                            >
                              {tag.name}
                            </span>
                          ))}
                          {contactTags.length > 3 && (
                            <span className="text-[10px] text-muted-foreground">
                              +{contactTags.length - 3}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground/50">
                          {t("noTags")}
                        </span>
                      )}
                    </td>
                    <td className="hidden px-4 py-3 md:table-cell">
                      {contact.is_subscribed ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-green-600">
                          <CheckCircle className="h-3.5 w-3.5" />
                          {tb("yes")}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                          <XCircle className="h-3.5 w-3.5" />
                          {tb("no")}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination */}
      {filteredCount > 0 && (
        <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm sm:px-8">
          <span className="text-muted-foreground">
            {t("pagination.range", { from: firstRow, to: lastRow, total: filteredCount })}
          </span>
          <div className="flex items-center gap-2">
            {isPending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
            <button
              onClick={() => navigate({ page: page - 1 })}
              disabled={page <= 1 || isPending}
              aria-label={t("pagination.previous")}
              className="inline-flex items-center gap-1 rounded-lg border border-input px-3 py-1.5 font-medium hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
              <span className="hidden sm:inline">{t("pagination.previous")}</span>
            </button>
            <span className="tabular-nums text-muted-foreground">
              {t("pagination.page", { page, pages: lastPage })}
            </span>
            <button
              onClick={() => navigate({ page: page + 1 })}
              disabled={page >= lastPage || isPending}
              aria-label={t("pagination.next")}
              className="inline-flex items-center gap-1 rounded-lg border border-input px-3 py-1.5 font-medium hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
            >
              <span className="hidden sm:inline">{t("pagination.next")}</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
