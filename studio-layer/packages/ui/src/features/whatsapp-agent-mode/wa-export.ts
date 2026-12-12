import type { WaContact } from "./wa-model";

/** CSV cell with quoting and spreadsheet formula-injection guard. */
export function waCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (/^[=+\-@\t\r]/u.test(text)) text = `'${text}`;
  return /[",\n\r;]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export const WA_CONTACT_CSV_COLUMNS = [
  "contact_id",
  "name",
  "phone",
  "company",
  "city",
  "segment",
  "email",
  "tags",
  "opt_in_status",
  "opt_in_source",
  "paused",
  "blocked",
  "mode_override",
  "pipeline_id",
  "stage_id",
  "summary",
  "last_message_at",
  "next_activity_at",
  "agent_id",
  "connection_id",
  "created_at",
  "updated_at",
] as const;

/**
 * CSV of the WhatsApp CRM contacts already loaded in the UI. This is a
 * contacts export only — the full backup (memories, jobs, campaigns,
 * activity) lives in the app data export; see maintenance-service.
 */
export function waContactsCsv(contacts: readonly WaContact[]): string {
  const rows = contacts.map((contact) =>
    [
      contact.contactId,
      contact.name,
      contact.phone,
      contact.company,
      contact.city ?? null,
      contact.segment ?? null,
      contact.email,
      contact.tags.join(" | "),
      contact.optInStatus,
      contact.optInSource,
      contact.paused,
      contact.blocked,
      contact.modeOverride,
      contact.pipelineId,
      contact.stageId,
      contact.summary,
      contact.lastMessageAt,
      contact.nextActivityAt,
      contact.agentId,
      contact.connectionId,
      contact.createdAt,
      contact.updatedAt,
    ]
      .map(waCsvCell)
      .join(","),
  );
  return `${WA_CONTACT_CSV_COLUMNS.join(",")}\n${rows.join("\n")}${rows.length ? "\n" : ""}`;
}

/** Triggers a browser/Electron download of the contacts CSV. */
export function downloadWaContactsCsv(contacts: readonly WaContact[]): void {
  const blob = new Blob([`\uFEFF${waContactsCsv(contacts)}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `whatsapp-crm-contatos-${new Date().toISOString().slice(0, 10)}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}
