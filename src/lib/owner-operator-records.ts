/**
 * Align Owner Operator Records (`rec_owners`) with compliance Owner Op class.
 *
 * Root cause of divergence: Scope "Owner Op" filters `Row.driverClass`, while
 * Records → Owner Operators is a separate document store. Marking someone Owner
 * Operator on DMV/Drivers never created a Records card (Farid vs Riaz/Shakeel).
 *
 * Safe rules:
 * - Records is the home for OO document/person cards.
 * - Classification → ensure membership in `rec_owners` (add placeholder only if missing).
 * - Never invent compliance classification from Records names.
 * - Never move/delete compliance docs or existing Records files.
 * - Demote to Company leaves Records rows intact (no silent delete).
 */
import {
  cellsOf,
  uid,
  type AppData,
  type Row,
  type SectionData,
} from "./sections";
import { isOwnerOperator } from "./driver-meta";

export const REC_OWNERS_ID = "rec_owners";

/** Same shape as store RECORD_HEADERS / RECORD_ACTIVE_COL — kept local to avoid store↔lib cycles. */
export const OO_RECORD_HEADERS = [
  "Name",
  "Document",
  "Status",
  "Expiry Date",
  "Notes",
  "Active Status",
] as const;
export const OO_RECORD_ACTIVE_COL = 5;

const NAME_SECTIONS = ["dmv", "ssccdl", "medical", "queries", "docs", "info"] as const;

function asText(v: unknown) {
  return v == null ? "" : typeof v === "string" ? v : String(v);
}

export function recordPersonKey(name: unknown) {
  return asText(name).trim().toLowerCase();
}

function emptyOwnersSection(): SectionData {
  return {
    headers: [...OO_RECORD_HEADERS],
    widths: OO_RECORD_HEADERS.map((_, i) => (i === OO_RECORD_ACTIVE_COL ? 150 : 200)),
    hidden: OO_RECORD_HEADERS.map(() => false),
    rows: [],
  };
}

/** Resolve display name from compliance sections — never invent. */
export function complianceDriverName(data: AppData, driverId: string): string {
  for (const id of NAME_SECTIONS) {
    const rows = data.sections[id]?.rows;
    if (!Array.isArray(rows)) continue;
    const r = rows.find((x) => x.driverId === driverId);
    if (!r) continue;
    const n = asText(cellsOf(r)[0]).trim();
    if (n) return n;
  }
  return "";
}

/** True when `rec_owners` already has this person (by compliance driverId or name). */
export function ownerOperatorRecordExists(
  data: AppData,
  driverId: string,
  personName?: string,
): boolean {
  const sec = data.sections[REC_OWNERS_ID];
  const rows = Array.isArray(sec?.rows) ? sec!.rows : [];
  if (!rows.length) return false;
  if (driverId && rows.some((r) => r.driverId === driverId)) return true;
  const key = recordPersonKey(personName ?? "");
  if (!key) return false;
  return rows.some((r) => recordPersonKey(cellsOf(r)[0]) === key);
}

/**
 * Ensure one membership/document row in Records → Owner Operators for a classified OO.
 * Adds only when missing. Preserves all existing rows. Uses real compliance `driverId`
 * so Scope and Records share identity without name-guess reclassification.
 */
export function ensureOwnerOperatorRecord(
  data: AppData,
  driverId: string,
  personName?: string,
): { data: AppData; added: boolean } {
  if (!driverId) return { data, added: false };
  const name = asText(personName).trim() || complianceDriverName(data, driverId);
  if (!name) return { data, added: false };
  if (ownerOperatorRecordExists(data, driverId, name)) {
    return { data, added: false };
  }

  const secRaw = data.sections[REC_OWNERS_ID] ?? emptyOwnersSection();
  const sec: SectionData = {
    ...secRaw,
    headers: Array.isArray(secRaw.headers) && secRaw.headers.length
      ? [...secRaw.headers]
      : [...OO_RECORD_HEADERS],
    rows: Array.isArray(secRaw.rows) ? [...secRaw.rows] : [],
  };

  const cells = [
    name,
    "Membership",
    "On File",
    "",
    "Linked from compliance Owner Operator class — documents stay here",
    "Active",
  ];
  while (cells.length < (sec.headers?.length ?? OO_RECORD_HEADERS.length)) {
    cells.push(cells.length === OO_RECORD_ACTIVE_COL ? "Active" : "");
  }

  const row: Row = {
    id: `${REC_OWNERS_ID}_${uid()}`,
    driverId, // real compliance id — durable link, not r_*
    cells,
    addedAt: Date.now(),
  };

  return {
    data: {
      ...data,
      sections: {
        ...data.sections,
        [REC_OWNERS_ID]: { ...sec, rows: [...sec.rows, row] },
      },
    },
    added: true,
  };
}

/**
 * Heal: every compliance Owner Operator gets a Records card if missing.
 * Idempotent. Never removes Records people who are not (yet) classified.
 */
export function syncOwnerOperatorRecords(input: AppData): {
  data: AppData;
  changed: string[];
  addedDriverIds: string[];
} {
  const ooIds = new Set<string>();
  for (const [sectionId, sec] of Object.entries(input.sections ?? {})) {
    if (sectionId.startsWith("rec_")) continue;
    const rows = sec?.rows;
    if (!Array.isArray(rows)) continue;
    for (const r of rows) {
      if (!r?.driverId) continue;
      if (isOwnerOperator(input, r.driverId)) ooIds.add(r.driverId);
    }
  }

  let data = input;
  const addedDriverIds: string[] = [];
  for (const driverId of ooIds) {
    const next = ensureOwnerOperatorRecord(data, driverId);
    if (next.added) {
      data = next.data;
      addedDriverIds.push(driverId);
    }
  }

  return {
    data,
    changed: addedDriverIds.length ? [REC_OWNERS_ID] : [],
    addedDriverIds,
  };
}
