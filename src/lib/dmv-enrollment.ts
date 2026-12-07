/**
 * DMV DEL Completed + Enrolled tracking — stored on DMV Row jsonb only.
 * Never mutates Future Plan text (cells[7]) or DMV status dropdown.
 * Never auto-sets enrolled when DEL flips on. Toggles are independent.
 */
import {
  cellsOf,
  rowsOf,
  type AppData,
  type DelEnrollmentHistoryEntry,
  type Row,
} from "./sections";

export type EnrollmentPhase =
  | "del_pending"
  | "enrollment_pending"
  | "enrollment_complete"
  | "enrolled_only";

/** Compact DMV table filter ids (pill-aligned). */
export type EnrollmentFilterId = "all" | "del" | "enrolled" | "enrolled_only";

export type DmvEnrollmentPatch = {
  delCompleted?: boolean;
  enrolled?: boolean;
  delCompletedDate?: string;
  enrolledDate?: string;
  delEnrollmentFollowUp?: string;
};

/** Minimal shape for phase helpers (full Row not required). */
export type EnrollmentFlags = {
  delCompleted?: boolean | undefined;
  enrolled?: boolean | undefined;
};

export function isDelCompleted(row: EnrollmentFlags | null | undefined): boolean {
  return Boolean(row?.delCompleted);
}

export function isEnrolled(row: EnrollmentFlags | null | undefined): boolean {
  return Boolean(row?.enrolled);
}

/** Derived state from independent toggles (history / audit labels). */
export function enrollmentPhase(row: EnrollmentFlags | null | undefined): EnrollmentPhase {
  const del = isDelCompleted(row);
  const en = isEnrolled(row);
  if (del && en) return "enrollment_complete";
  if (del) return "enrollment_pending";
  if (en) return "enrolled_only";
  return "del_pending";
}

export function enrollmentPhaseLabel(phase: EnrollmentPhase): string {
  switch (phase) {
    case "enrollment_complete":
      return "DEL + Enrolled";
    case "enrollment_pending":
      return "DEL";
    case "enrolled_only":
      return "Enrolled";
    default:
      return "Neither";
  }
}

export function enrollmentPhaseLabelOf(row: EnrollmentFlags | null | undefined): string {
  return enrollmentPhaseLabel(enrollmentPhase(row));
}

/** True when row matches the compact filter (all / DEL on / Enrolled on / Enrolled without DEL). */
export function matchesEnrollmentFilter(
  row: EnrollmentFlags | null | undefined,
  filter: EnrollmentFilterId,
): boolean {
  if (filter === "all") return true;
  if (filter === "del") return isDelCompleted(row);
  if (filter === "enrolled") return isEnrolled(row);
  if (filter === "enrolled_only") return enrollmentPhase(row) === "enrolled_only";
  return true;
}

/** Heal persisted table prefs from the prior workflow filter ids. */
export function healEnrollmentFilter(raw: unknown): EnrollmentFilterId {
  if (raw === "del" || raw === "enrolled" || raw === "all" || raw === "enrolled_only") {
    return raw;
  }
  // Legacy workflow chips → neutral All (compact filter replaced phases).
  if (
    raw === "del_pending" ||
    raw === "enrollment_pending" ||
    raw === "enrollment_complete"
  ) {
    return "all";
  }
  return "all";
}

function asIsoDate(raw: unknown): string {
  if (raw == null) return "";
  const t = typeof raw === "string" ? raw.trim() : String(raw).trim();
  if (!t) return "";
  // Accept YYYY-MM-DD only for stored dates (input[type=date]).
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  return t;
}

function asFollowUp(raw: unknown): string {
  if (raw == null) return "";
  return typeof raw === "string" ? raw : String(raw);
}

function healHistoryEntry(raw: unknown): DelEnrollmentHistoryEntry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const e = raw as Record<string, unknown>;
  let at: number | null = null;
  const rawAt = e.at;
  if (typeof rawAt === "number" && Number.isFinite(rawAt)) at = rawAt;
  else if (typeof rawAt === "string" && rawAt.trim()) {
    const n = Date.parse(rawAt);
    at = Number.isFinite(n) ? n : null;
  }
  if (at == null) return null;
  const delCompleted = Boolean(e.delCompleted);
  const enrolled = Boolean(e.enrolled);
  const rawLabel = e.label;
  const label =
    typeof rawLabel === "string" && rawLabel.trim()
      ? rawLabel.trim()
      : enrollmentPhaseLabel(
          delCompleted && enrolled
            ? "enrollment_complete"
            : delCompleted
              ? "enrollment_pending"
              : enrolled
                ? "enrolled_only"
                : "del_pending",
        );
  const note = typeof e.note === "string" ? e.note : undefined;
  return note != null && note !== ""
    ? { at, delCompleted, enrolled, label, note }
    : { at, delCompleted, enrolled, label };
}

export function healDelEnrollmentHistory(
  raw: unknown,
): DelEnrollmentHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: DelEnrollmentHistoryEntry[] = [];
  for (const slot of raw) {
    const h = healHistoryEntry(slot);
    if (h) out.push(h);
  }
  return out;
}

export function delEnrollmentHistoryOf(data: AppData, driverId: string): DelEnrollmentHistoryEntry[] {
  const rows = rowsOf(data.sections.dmv);
  const r = rows.find((x) => x.driverId === driverId);
  return healDelEnrollmentHistory(r?.delEnrollmentHistory);
}

/**
 * Patch DEL/Enrolled on a single DMV row (by row id).
 * Preserves cells (including Future Plan text) exactly.
 * Never auto-enrolls when DEL becomes true.
 * Toggles are independent — clearing DEL does not clear enrolled.
 */
export function applyDmvEnrollment(
  data: AppData,
  rowId: string,
  patch: DmvEnrollmentPatch,
  at = Date.now(),
): AppData {
  const sec = data.sections.dmv;
  if (!sec || !Array.isArray(sec.rows)) return data;

  let touched = false;
  const rows = sec.rows.map((r) => {
    if (r.id !== rowId) return r;

    const prevDel = isDelCompleted(r);
    const prevEn = isEnrolled(r);
    const prevDelDate = asIsoDate(r.delCompletedDate);
    const prevEnDate = asIsoDate(r.enrolledDate);
    const prevFollow = asFollowUp(r.delEnrollmentFollowUp);

    const nextDel = patch.delCompleted !== undefined ? Boolean(patch.delCompleted) : prevDel;
    const nextEn = patch.enrolled !== undefined ? Boolean(patch.enrolled) : prevEn;

    let nextDelDate =
      patch.delCompletedDate !== undefined ? asIsoDate(patch.delCompletedDate) : prevDelDate;
    let nextEnDate =
      patch.enrolledDate !== undefined ? asIsoDate(patch.enrolledDate) : prevEnDate;
    const nextFollow =
      patch.delEnrollmentFollowUp !== undefined
        ? asFollowUp(patch.delEnrollmentFollowUp)
        : prevFollow;

    if (!nextDel) nextDelDate = "";
    if (!nextEn) nextEnDate = "";

    // Stamp dates when toggles flip on and no date provided (kept in jsonb; no UI inputs).
    if (nextDel && !prevDel && patch.delCompletedDate === undefined && !nextDelDate) {
      nextDelDate = new Date(at).toISOString().slice(0, 10);
    }
    if (nextEn && !prevEn && patch.enrolledDate === undefined && !nextEnDate) {
      nextEnDate = new Date(at).toISOString().slice(0, 10);
    }

    const same =
      nextDel === prevDel &&
      nextEn === prevEn &&
      nextDelDate === prevDelDate &&
      nextEnDate === prevEnDate &&
      nextFollow === prevFollow;
    if (same) return r;

    touched = true;
    const phase = enrollmentPhaseLabel(
      nextDel && nextEn
        ? "enrollment_complete"
        : nextDel
          ? "enrollment_pending"
          : nextEn
            ? "enrolled_only"
            : "del_pending",
    );
    const notes: string[] = [];
    if (nextDel !== prevDel) notes.push(nextDel ? "DEL on" : "DEL off");
    if (nextEn !== prevEn) notes.push(nextEn ? "Enrolled on" : "Enrolled off");
    if (nextDelDate !== prevDelDate) notes.push(`DEL date → ${nextDelDate || "cleared"}`);
    if (nextEnDate !== prevEnDate) notes.push(`Enrolled date → ${nextEnDate || "cleared"}`);
    if (nextFollow !== prevFollow) notes.push("Follow-up updated");

    const entry: DelEnrollmentHistoryEntry = {
      at,
      delCompleted: nextDel,
      enrolled: nextEn,
      label: phase,
      note: notes.join("; ") || "Updated",
    };
    const delEnrollmentHistory = [
      ...healDelEnrollmentHistory(r.delEnrollmentHistory),
      entry,
    ];

    // Spread preserves cells array reference when unchanged — Future Plan text untouched.
    return {
      ...r,
      delCompleted: nextDel,
      enrolled: nextEn,
      delCompletedDate: nextDelDate,
      enrolledDate: nextEnDate,
      delEnrollmentFollowUp: nextFollow,
      delEnrollmentHistory,
    };
  });

  if (!touched) return data;
  return { ...data, sections: { ...data.sections, dmv: { ...sec, rows } } };
}

/** Driver display name from DMV row for audit messages. */
export function dmvRowDriverName(row: Row | null | undefined): string {
  const n = (cellsOf(row)[0] ?? "").trim();
  return n || "(unnamed)";
}
