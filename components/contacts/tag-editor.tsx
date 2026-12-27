"use client";

import { useId, useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useT } from "@/lib/i18n/provider";

export interface EditableTag {
  id: string;
  name: string;
  color: string | null;
}

/** The tags of one contact, to add and remove by hand. */
export function TagEditor({ contactId, workspaceId, initialTags }: {
  contactId: string;
  workspaceId: string;
  initialTags: EditableTag[];
}) {
  const t = useT("contacts.tagEditor");
  const listId = useId();
  const [tags, setTags] = useState(initialTags);
  const [known, setKnown] = useState<string[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  function open() {
    setAdding(true);
    if (known) return;
    createClient().from("tags").select("name").eq("workspace_id", workspaceId).order("name").limit(500)
      .then(({ data }) => setKnown((data ?? []).map((x) => x.name)));
  }

  async function save(tagName: string, action: "add" | "remove") {
    if (!tagName.trim() || busy) return;
    setBusy(tagName);
    setFailed(false);
    try {
      const res = await fetch(`/api/v1/contacts/${contactId}/tags`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: tagName, action }),
      });
      if (!res.ok) throw new Error();
      const tag = ((await res.json()) as { tag: EditableTag | null }).tag;
      setTags((cur) => {
        const rest = cur.filter((x) => x.id !== tag?.id && x.name !== tagName);
        return action === "add" && tag ? [...rest, tag] : rest;
      });
      if (action === "add") {
        setName("");
        setAdding(false);
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tags.map((tag) => (
        <span
          key={tag.id}
          className="inline-flex items-center gap-1 rounded-full border border-border py-0.5 pl-2.5 pr-1 text-xs font-medium"
          style={tag.color ? { backgroundColor: `${tag.color}20`, borderColor: `${tag.color}60` } : undefined}
        >
          {tag.name}
          <button
            type="button"
            onClick={() => save(tag.name, "remove")}
            disabled={!!busy}
            aria-label={t("remove", { name: tag.name })}
            title={t("remove", { name: tag.name })}
            className="rounded-full p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
          >
            {busy === tag.name ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <X className="h-3 w-3" aria-hidden />}
          </button>
        </span>
      ))}
      {adding ? (
        <form onSubmit={(e) => { e.preventDefault(); void save(name, "add"); }} className="inline-flex items-center gap-1">
          <input
            autoFocus
            list={listId}
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setAdding(false)}
            aria-label={t("name")}
            placeholder={t("name")}
            className="w-36 rounded-full border border-input bg-background px-2.5 py-0.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <datalist id={listId}>{(known ?? []).filter((n) => !tags.some((x) => x.name === n)).map((n) => <option key={n} value={n} />)}</datalist>
          <button type="submit" disabled={!name.trim() || !!busy} className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground disabled:opacity-50">
            {t("save")}
          </button>
        </form>
      ) : (
        <button type="button" onClick={open} className="inline-flex items-center gap-1 rounded-full border border-dashed border-input px-2.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
          <Plus className="h-3 w-3" aria-hidden />
          {t("add")}
        </button>
      )}
      {failed && <span role="alert" className="text-xs">{t("failed")}</span>}
    </div>
  );
}
