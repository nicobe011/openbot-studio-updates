import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  waErrorCode,
  waErrorMessage,
  waLastErrorMessage,
} from "../../packages/ui/src/features/whatsapp-agent-mode/wa-errors";
import { waContactsCsv } from "../../packages/ui/src/features/whatsapp-agent-mode/wa-export";
import type { WaContact } from "../../packages/ui/src/features/whatsapp-agent-mode/wa-model";
import { WaAgentModeError } from "../backend/whatsapp-agent-mode/wa-types";
import type { WaAgentModeStore } from "../backend/whatsapp-agent-mode/wa-store";
import { localizeWaError, whatsappCrmExport } from "./whatsapp-agent-mode-service";
import { whatsappContactsCsvFromExport } from "./maintenance-service";

const t = (key: string) => `t:${key}`;

describe("localizeWaError", () => {
  it("rewrites known codes to Portuguese with a stable [code] suffix, without leaking the original text", () => {
    const localized = localizeWaError(new WaAgentModeError("consent_required", "secret-ish English detail"));
    expect(localized).toBeInstanceOf(WaAgentModeError);
    const error = localized as WaAgentModeError;
    expect(error.code).toBe("consent_required");
    expect(error.message).toContain("opt-in");
    expect(error.message).toContain("[consent_required]");
    expect(error.message).not.toContain("secret-ish");
  });

  it("still localizes unknown wa codes and passes other errors through", () => {
    const unknown = localizeWaError(new WaAgentModeError("brand_new_code", "English")) as WaAgentModeError;
    expect(unknown.message).toContain("[brand_new_code]");
    expect(unknown.message).not.toContain("English");
    const other = new Error("boom");
    expect(localizeWaError(other)).toBe(other);
  });
});

describe("wa error UI mapping", () => {
  it("extracts codes from IPC-wrapped messages, bare lastError values, and code properties", () => {
    expect(waErrorCode(new Error("Error invoking remote method: mensagem [daily_limit]"))).toBe("daily_limit");
    expect(waErrorCode("send_blocked_at_dispatch")).toBe("send_blocked_at_dispatch");
    expect(waErrorCode({ code: "manual_mode" })).toBe("manual_mode");
    expect(waErrorCode(new Error("totally unrelated"))).toBeNull();
  });

  it("maps to the i18n key and never shows raw free text", () => {
    expect(waErrorMessage(t, new Error("x [contact_opted_out]"), "fallback")).toBe(
      "t:crm.wa.error.contactOptedOut [contact_opted_out]",
    );
    expect(waLastErrorMessage(t, "cancelled_by_user")).toBe("t:crm.wa.error.cancelledByUser [cancelled_by_user]");
    expect(waLastErrorMessage(t, "raw english failure with token=abc")).toBe("t:crm.wa.error.unknown");
    expect(waLastErrorMessage(t, null)).toBeNull();
  });
});

describe("whatsapp CRM export", () => {
  it("exports allowlisted wa_* tables, drops secret columns, tolerates missing tables", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(
      "CREATE TABLE wa_contacts (contact_id TEXT, name TEXT, phone TEXT, city TEXT, segment TEXT, session_token TEXT)",
    );
    db.prepare("INSERT INTO wa_contacts VALUES (?, ?, ?, ?, ?, ?)").run(
      "c1",
      "=SUM(A1:A2)",
      "+5511999999999",
      "São Paulo",
      "varejo",
      "must-not-export",
    );
    const data = whatsappCrmExport({ db } as WaAgentModeStore);
    expect(data.tables.wa_contacts).toHaveLength(1);
    expect(data.tables.wa_contacts?.[0]).toMatchObject({ contact_id: "c1", city: "São Paulo", segment: "varejo" });
    expect(JSON.stringify(data)).not.toContain("must-not-export");
    expect(data.tables.wa_activity).toEqual([]);
    const csv = whatsappContactsCsvFromExport(data);
    expect(csv).toContain("contact_id,name,phone,city,segment");
    expect(csv).toContain("'=SUM(A1:A2)");
    db.close();
  });

  it("builds the UI contacts CSV with city/segment and formula guard", () => {
    const contact = {
      contactId: "c1",
      connectionId: "conn",
      agentId: "agent",
      phone: "+5511999999999",
      jid: null,
      name: "@evil",
      company: null,
      city: "Campinas",
      segment: "clínicas",
      email: null,
      crmCustomerId: null,
      pipelineId: null,
      stageId: null,
      stagePosition: 0,
      modeOverride: null,
      paused: false,
      optInStatus: "granted",
      optInSource: "site",
      optOutAt: null,
      blocked: false,
      tags: ["lead"],
      summary: null,
      lastMessageAt: null,
      nextActivityAt: null,
      createdAt: "2026-12-11T00:00:00.000Z",
      updatedAt: "2026-12-11T00:00:00.000Z",
    } satisfies WaContact;
    const csv = waContactsCsv([contact]);
    expect(csv.split("\n")[0]).toContain("city,segment");
    expect(csv).toContain("Campinas,clínicas");
    expect(csv).toContain("'@evil");
  });
});
