/**
 * Compliance History timeline — reuse existing audit sources only.
 * Never invents history events. Gaps are labeled honestly.
 *
 * Sources:
 * - Row.addedAt (wizard add)
 * - classHistory / rosterHistory on rows
 * - Portal activity (cloud or local cache) — when provided by caller
 * - Sensitive in-memory audit (rate/drug) — when provided
 */
import { fmtDate } from "./alerts";
import { classHistoryOf, rosterHistoryOf, rosterKindOf, driverClassOf } from "./driver-meta";
import { delEnrollmentHistoryOf } from "./dmv-enrollment";
import {
  designationLabel,
  healClearinghouseQueries,
  lifecycleLabel,
  purposeLabel,
  typeLabel,
} from "./clearinghouse-queries";
import { SECTIONS, cellsOf, rowsOf, type AppData } from "./sections";
import type { LocalActivity } from "./portal-local";
import type { SensitiveAuditEntry } from "./driver-hr/sensitive-audit";

export type HistorySource =
  | "added_at"
  | "class_history"
  | "roster_history"
  | "del_enrollment_history"
  | "clearinghouse_query_history"
  | "portal_activity"
  | "sensitive_audit";

export type ComplianceHistoryEvent = {
  id: string;
  at: number;
  atLabel: string;
  source: HistorySource;
  title: string;
  detail: string;
  driverId: string | null;
  actor: string | null;
  sectionId: string | null;
};

export type PortalActivityLike = {
  id: string | number;
  actor_name: string;
  action: string;
  section_id: string;
  occurred_at: string;
};

function nameOf(data: AppData, driverId: string): string {
  for (const def of SECTIONS) {
    const rows = data.sections[def.id]?.rows;
    if (!Array.isArray(rows)) continue;
    const r = rows.find((x) => x.driverId === driverId);
    const n = (cellsOf(r)[0] ?? "").trim();
    if (n) return n;
  }
  return driverId;
}

function allDriverIds(data: AppData): string[] {
  const ids = new Set<string>();
  for (const def of SECTIONS) {
    const rows = data.sections[def.id]?.rows;
    if (!Array.isArray(rows)) continue;
    for (const r of rows) ids.add(r.driverId);
  }
  return [...ids];
}

/** Coerce history timestamps — corrupt cloud/local `at` may be non-numeric. */
function asAtMs(at: unknown): number | null {
  if (typeof at === "number" && Number.isFinite(at)) return at;
  if (typeof at === "string" && at.trim()) {
    const n = Date.parse(at);
    return Number.isFinite(n) ? n : null;
  }
  const n = Number(at);
  return Number.isFinite(n) ? n : null;
}

function labelTime(at: unknown): string {
  const ms = asAtMs(at);
  if (ms == null) return "—";
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return "—";
  }
}

/** Safe ISO for `<time dateTime>` — `Invalid Date#toISOString` throws RangeError. */
export function historyAtIso(at: unknown): string {
  const ms = asAtMs(at);
  if (ms == null) return "";
  try {
    return new Date(ms).toISOString();
  } catch {
    return "";
  }
}

/** Build timeline from known durable / in-memory sources. Does not invent events. */
export function buildComplianceHistory(
  data: AppData,
  opts?: {
    portalActivity?: PortalActivityLike[] | LocalActivity[];
    sensitiveAudit?: SensitiveAuditEntry[];
    driverId?: string;
    limit?: number;
  },
): ComplianceHistoryEvent[] {
  const events: ComplianceHistoryEvent[] = [];
  const filterDriver = opts?.driverId;
  const drivers = filterDriver ? [filterDriver] : allDriverIds(data);

  for (const driverId of drivers) {
    const name = nameOf(data, driverId);

    // addedAt — first seen on any row for this driver
    let addedAt: number | undefined;
    for (const def of SECTIONS) {
      const r = rowsOf(data.sections[def.id]).find((x) => x.driverId === driverId);
      if (r?.addedAt != null && (addedAt == null || r.addedAt < addedAt)) addedAt = r.addedAt;
    }
    const addedMs = asAtMs(addedAt);
    if (addedMs != null) {
      events.push({
        id: `added:${driverId}:${addedMs}`,
        at: addedMs,
        atLabel: labelTime(addedMs),
        source: "added_at",
        title: "Driver added",
        detail: `${name} was added via Add Driver (wizard timestamp).`,
        driverId,
        actor: null,
        sectionId: null,
      });
    }

    for (const h of classHistoryOf(data, driverId)) {
      const at = asAtMs(h?.at);
      if (at == null) continue;
      events.push({
        id: `class:${driverId}:${at}:${h.from}:${h.to}`,
        at,
        atLabel: labelTime(at),
        source: "class_history",
        title: "Driver class changed",
        detail: `${name}: ${h.from} → ${h.to} (current: ${driverClassOf(data, driverId)}).`,
        driverId,
        actor: null,
        sectionId: null,
      });
    }

    for (const h of rosterHistoryOf(data, driverId)) {
      const at = asAtMs(h?.at);
      if (at == null) continue;
      events.push({
        id: `roster:${driverId}:${at}:${h.from}:${h.to}`,
        at,
        atLabel: labelTime(at),
        source: "roster_history",
        title: "Roster kind changed",
        detail: `${name}: ${h.from} → ${h.to} (current: ${rosterKindOf(data, driverId)}).`,
        driverId,
        actor: null,
        sectionId: null,
      });
    }

    for (const h of delEnrollmentHistoryOf(data, driverId)) {
      const at = asAtMs(h?.at);
      if (at == null) continue;
      events.push({
        id: `del-enroll:${driverId}:${at}:${h.delCompleted}:${h.enrolled}`,
        at,
        atLabel: labelTime(at),
        source: "del_enrollment_history",
        title: "DMV DEL / Enrollment",
        detail: `${name}: ${h.label}${h.note ? ` — ${h.note}` : ""}.`,
        driverId,
        actor: null,
        sectionId: "dmv",
      });
    }

    const qRow = rowsOf(data.sections.queries).find((x) => x.driverId === driverId);
    if (qRow) {
      // Persisted jsonb only — never flood timeline with derived live-slot views.
      for (const q of healClearinghouseQueries(qRow.clearinghouseQueries)) {
        const at = asAtMs(q.lastUpdatedAt) ?? asAtMs(q.createdAt);
        if (at == null || at === 0) continue;
        events.push({
          id: `ch-query:${driverId}:${q.id}:${at}`,
          at,
          atLabel: labelTime(at),
          source: "clearinghouse_query_history",
          title: `Clearinghouse ${purposeLabel(q.purpose)}`,
          detail: `${name}: ${lifecycleLabel(q.lifecycle)} · ${designationLabel(q.designation)} · ${typeLabel(q.queryType)}${q.needsReview ? " · Needs Review" : ""}.`,
          driverId,
          actor: null,
          sectionId: "queries",
        });
      }
    }
  }

  // Portal activity — section-level; attribute to a driver only when action text contains the name.
  const portalActivity = Array.isArray(opts?.portalActivity) ? opts!.portalActivity : [];
  for (const entry of portalActivity) {
    const at = Date.parse(entry.occurred_at);
    if (!Number.isFinite(at)) continue;

    let matchedDriver: string | null = null;
    const actionText =
      entry.action == null
        ? ""
        : typeof entry.action === "string"
          ? entry.action
          : String(entry.action);
    for (const driverId of allDriverIds(data)) {
      const n = nameOf(data, driverId).toLowerCase();
      if (n && n !== "(unnamed)" && actionText.toLowerCase().includes(n)) {
        matchedDriver = driverId;
        break;
      }
    }

    // When filtering to one driver, skip events we cannot attribute to them (never invent).
    if (filterDriver && matchedDriver !== filterDriver) continue;

    const sectionId =
      entry.section_id == null
        ? ""
        : typeof entry.section_id === "string"
          ? entry.section_id
          : String(entry.section_id);
    const actorName =
      entry.actor_name == null
        ? ""
        : typeof entry.actor_name === "string"
          ? entry.actor_name
          : String(entry.actor_name);
    events.push({
      id: `portal:${entry.id}`,
      at,
      atLabel: labelTime(at),
      source: "portal_activity",
      title: "Portal activity",
      detail: matchedDriver
        ? actionText
        : `${actionText} (section ${sectionId}; driver not attributed — no invented link)`,
      driverId: matchedDriver,
      actor: actorName || null,
      sectionId: sectionId || null,
    });
  }

  const sensitiveAudit = Array.isArray(opts?.sensitiveAudit) ? opts!.sensitiveAudit : [];
  for (const entry of sensitiveAudit) {
    const driverId =
      entry.driverId == null
        ? ""
        : typeof entry.driverId === "string"
          ? entry.driverId
          : String(entry.driverId);
    if (filterDriver && driverId !== filterDriver) continue;
    const at = asAtMs(entry?.at);
    if (at == null) continue;
    const action =
      entry.action == null
        ? ""
        : typeof entry.action === "string"
          ? entry.action
          : String(entry.action);
    const detail =
      entry.detail == null
        ? ""
        : typeof entry.detail === "string"
          ? entry.detail
          : String(entry.detail);
    const actor =
      entry.actor == null
        ? ""
        : typeof entry.actor === "string"
          ? entry.actor
          : String(entry.actor);
    events.push({
      id: `sensitive:${entry.id}`,
      at,
      atLabel: labelTime(at),
      source: "sensitive_audit",
      title: `Sensitive: ${action}`,
      detail: detail ? `${action} · ${detail}` : action,
      driverId,
      actor: actor || null,
      sectionId: null,
    });
  }

  events.sort((a, b) => (asAtMs(b.at) ?? 0) - (asAtMs(a.at) ?? 0));
  const limit = opts?.limit ?? 500;
  return events.slice(0, limit);
}

/** Honest empty-state copy when no durable history exists for a driver. */
export function complianceHistoryEmptyMessage(driverFiltered: boolean): string {
  if (driverFiltered) {
    return "No recorded history for this driver yet. Class/roster changes, Add Driver timestamps, and attributable portal activity appear here — nothing is invented.";
  }
  return "No compliance history events found from audit sources. Activity Logs, class/roster history, and sensitive audits feed this timeline when present.";
}

export function historySourceLabel(source: HistorySource): string {
  switch (source) {
    case "added_at":
      return "Add Driver";
    case "class_history":
      return "Class history";
    case "roster_history":
      return "Roster history";
    case "del_enrollment_history":
      return "DEL / Enrollment";
    case "clearinghouse_query_history":
      return "Clearinghouse queries";
    case "portal_activity":
      return "Portal activity";
    case "sensitive_audit":
      return "Sensitive audit";
  }
}

/** Date-only helper for tests / exports. */
export function historyDayLabel(at: number): string {
  return fmtDate(new Date(at));
}
