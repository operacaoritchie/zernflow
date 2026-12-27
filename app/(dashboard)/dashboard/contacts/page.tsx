import { getWorkspace } from "@/lib/workspace";
import { leadIdsIn, leadTimes, parseLeadFilter } from "@/lib/dashboard/metrics";
import { ContactsView } from "./contacts-view";

const PAGE_SIZE = 20;
/** Matches nothing: used when the lead filter is on and nobody qualifies. */
const NO_ID = "00000000-0000-0000-0000-000000000000";
const LEAD_CAP = 200;

/** Characters that would break a PostgREST `or=(...)` filter. */
function cleanSearch(raw: string | undefined): string {
  return (raw ?? "").replace(/[,()*%\\]/g, " ").trim().slice(0, 100);
}

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string; tag?: string; lead?: string }>;
}) {
  const params = await searchParams;
  const { workspace, role, supabase } = await getWorkspace();

  const search = cleanSearch(params.q);
  const tagId = params.tag && /^[0-9a-f-]{36}$/i.test(params.tag) ? params.tag : null;
  const requestedPage = Math.max(1, parseInt(params.page ?? "1", 10) || 1);

  // Lead filter: same rule as the Início panel (a phone saved in a phone-type
  // field; the lead's date is when the phone was first saved).
  const leadFilter = parseLeadFilter(params.lead);
  let leadIds: string[] | null = null;
  let leadTotal = 0;
  if (leadFilter) {
    const { data: defs } = await supabase
      .from("custom_field_definitions")
      .select("id")
      .eq("workspace_id", workspace.id)
      .eq("type", "phone");
    const phoneIds = (defs ?? []).map((d) => d.id);
    const { data: values } = phoneIds.length
      ? await supabase.from("contact_custom_fields").select("contact_id, updated_at").in("field_id", phoneIds).is("source", null).neq("value", "").limit(10000)
      : { data: [] as Array<{ contact_id: string; updated_at: string }> };
    const found = leadIdsIn(leadTimes(values ?? []), leadFilter, new Date(), LEAD_CAP);
    leadIds = found.ids;
    leadTotal = found.total;
  }

  const buildQuery = (page: number) => {
    const from = (page - 1) * PAGE_SIZE;
    let query = supabase
      .from("contacts")
      .select(
        tagId
          ? "*, contact_tags(tag_id, tags(*)), tag_filter:contact_tags!inner(tag_id)"
          : "*, contact_tags(tag_id, tags(*))",
        { count: "exact" }
      )
      .eq("workspace_id", workspace.id)
      .order("last_interaction_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (tagId) query = query.eq("tag_filter.tag_id", tagId);
    if (leadIds) query = query.in("id", leadIds.length ? leadIds : [NO_ID]);
    if (search) query = query.or(`display_name.ilike.%${search}%,email.ilike.%${search}%`);
    return query;
  };

  const [contactsRes, tagsRes, totalRes, fieldsRes] = await Promise.all([
    buildQuery(requestedPage),
    supabase.from("tags").select("*").eq("workspace_id", workspace.id).order("name"),
    supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspace.id),
    supabase.from("custom_field_definitions").select("slug, name, type").eq("workspace_id", workspace.id).order("name"),
  ]);

  let res = contactsRes;
  let page = requestedPage;
  const filteredCount = res.count ?? 0;
  const lastPage = Math.max(1, Math.ceil(filteredCount / PAGE_SIZE));
  // A page past the end (e.g. after filtering) falls back to the last one.
  if (page > lastPage) {
    page = lastPage;
    res = await buildQuery(page);
  }

  return (
    <ContactsView
      contacts={(res.data ?? []) as unknown as Parameters<typeof ContactsView>[0]["contacts"]}
      tags={tagsRes.data ?? []}
      workspaceId={workspace.id}
      canExport={role === "owner" || role === "admin"}
      importFields={fieldsRes.data ?? []}
      page={page}
      pageSize={PAGE_SIZE}
      filteredCount={filteredCount}
      totalCount={totalRes.count ?? 0}
      initialSearch={search}
      selectedTagId={tagId}
      leadFilter={leadFilter}
      leadsHidden={Math.max(0, leadTotal - LEAD_CAP)}
    />
  );
}
