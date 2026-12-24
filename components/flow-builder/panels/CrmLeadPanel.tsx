"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useT } from "@/lib/i18n/provider";

interface FieldOption {
  slug: string;
  name: string;
  type: string;
}

const selectClass =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring";

export function CrmLeadPanel({
  data,
  onChange,
}: {
  data: Record<string, unknown>;
  onChange: (data: Record<string, unknown>) => void;
}) {
  const t = useT("builder");
  const [fields, setFields] = useState<FieldOption[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    createClient()
      .from("custom_field_definitions")
      .select("slug, name, type")
      .order("name", { ascending: true })
      .then(({ data: rows, error }) => {
        if (!alive) return;
        setFailed(!!error);
        setFields(rows ?? []);
      });
    return () => {
      alive = false;
    };
  }, []);

  const phoneField = (data.phoneField as string) || "";
  const nameField = (data.nameField as string) || "";
  const list = fields ?? [];
  // Phone fields first: it is almost always the one wanted here.
  const phoneOptions = [...list].sort((a, b) => Number(b.type === "phone") - Number(a.type === "phone"));
  const chosen = list.find((f) => f.slug === phoneField);
  // Keeps a saved choice visible even if the field was renamed or removed.
  const missing = (slug: string) => slug && !list.some((f) => f.slug === slug) && <option value={slug}>{slug}</option>;

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-muted p-4">
        <p className="text-sm font-medium text-foreground">{t("nodeTypes.crmLead")}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t("crmLead.description")}</p>
      </div>
      {fields === null ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {t("crmLead.loading")}
        </div>
      ) : failed || list.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t(failed ? "crmLead.loadFailed" : "crmLead.empty")}</p>
      ) : (
        <>
          <label className="block text-xs font-semibold text-foreground">
            <span className="mb-2 block">{t("crmLead.phone")}</span>
            <select value={phoneField} onChange={(e) => onChange({ ...data, phoneField: e.target.value })} className={selectClass}>
              <option value="">{t("crmLead.selectPhone")}</option>
              {missing(phoneField)}
              {phoneOptions.map((f) => (
                <option key={f.slug} value={f.slug}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          {chosen && chosen.type !== "phone" && (
            <p className="text-xs text-amber-700 dark:text-amber-400">{t("crmLead.notPhone")}</p>
          )}
          <label className="block text-xs font-semibold text-foreground">
            <span className="mb-2 block">{t("crmLead.name")}</span>
            <select value={nameField} onChange={(e) => onChange({ ...data, nameField: e.target.value })} className={selectClass}>
              <option value="">{t("crmLead.profileName")}</option>
              {missing(nameField)}
              {list.map((f) => (
                <option key={f.slug} value={f.slug}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <p className="text-xs text-muted-foreground">{t("crmLead.hint")}</p>
    </div>
  );
}
