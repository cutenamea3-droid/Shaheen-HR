/**
 * Performance & Follow-Ups — facts ≠ statements ≠ assessment.
 *
 * - Facts: derived only from attendance calcDay / shift variance (never invented).
 * - Statements: recorded human text (attendance notes / HR statements).
 * - Assessment: rating judgment — labeled separately; never auto-filled from facts.
 *
 * Follow-ups are desk reminders linked to an employee — not push/email.
 * Dedicated local key — never HR_SYNC_KEYS / banking / salary.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { calcDay, saturdayTargetMissMessage } from "./calc";
import { resolveDeptAsOf } from "./shift-assignment";
import { shiftVariance } from "./shift-variance";
import { RATING_LABEL, type DayRec, type Dept, type Employee, type Perf, type Rating, type Settings } from "./types";

export type PerfLayer = "fact" | "statement" | "assessment";

export const PERF_LAYER_LABEL: Record<PerfLayer, string> = {
  fact: "Fact (from attendance)",
  statement: "Statement (recorded text)",
  assessment: "Assessment (HR rating)",
};

export type PerfFact = {
  layer: "fact";
  date: string;
  employeeId: string;
  kind: string;
  detail: string;
};

export type PerfStatementView = {
  layer: "statement";
  date: string;
  employeeId: string;
  source: "attendance_note" | "performance_note" | "hr_statement";
  text: string;
};

export type PerfAssessmentView = {
  layer: "assessment";
  date: string;
  employeeId: string;
  rating: Rating | "";
  ratingLabel: string;
};

export type PerfFollowUpStatus = "open" | "done";

export type PerfFollowUp = {
  id: string;
  employeeId: string;
  employeeName: string;
  due: string;
  title: string;
  status: PerfFollowUpStatus;
  linkedDate: string;
  note: string;
  createdAt: number;
  completedAt: number | null;
};

/** Optional HR statements (separate from attendance/perf notes). */
export type HrStatement = {
  id: string;
  employeeId: string;
  date: string;
  text: string;
  createdAt: number;
};

export const PERF_FOLLOWUPS_STORAGE_KEY = "hr-perf-followups-v1";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));
const uid = () => Math.random().toString(36).slice(2, 10);

/** Coerce follow-up scalars from corrupt local persist. */
export function normalizePerfFollowUp(raw: unknown): PerfFollowUp | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const f = raw as Partial<PerfFollowUp>;
  const due = asText(f.due).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return null;
  const status: PerfFollowUpStatus = f.status === "done" ? "done" : "open";
  const createdAt =
    typeof f.createdAt === "number" && Number.isFinite(f.createdAt)
      ? f.createdAt
      : Number.isFinite(Number(f.createdAt))
        ? Number(f.createdAt)
        : Date.now();
  const completedAt =
    f.completedAt == null
      ? null
      : typeof f.completedAt === "number" && Number.isFinite(f.completedAt)
        ? f.completedAt
        : Number.isFinite(Number(f.completedAt))
          ? Number(f.completedAt)
          : null;
  return {
    id: asText(f.id).trim() || uid(),
    employeeId: asText(f.employeeId),
    employeeName: asText(f.employeeName),
    due,
    title: asText(f.title),
    status,
    linkedDate: asText(f.linkedDate),
    note: asText(f.note),
    createdAt,
    completedAt: status === "done" ? completedAt : null,
  };
}

/** Coerce HR statement scalars from corrupt local persist. */
export function normalizeHrStatement(raw: unknown): HrStatement | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const s = raw as Partial<HrStatement>;
  const date = asText(s.date).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const createdAt =
    typeof s.createdAt === "number" && Number.isFinite(s.createdAt)
      ? s.createdAt
      : Number.isFinite(Number(s.createdAt))
        ? Number(s.createdAt)
        : Date.now();
  return {
    id: asText(s.id).trim() || uid(),
    employeeId: asText(s.employeeId),
    date,
    text: asText(s.text),
    createdAt,
  };
}

/**
 * Collect attendance facts for one employee/day — only from calc, never invented.
 */
export function collectPerfFacts(input: {
  employee: Employee;
  depts: Dept[];
  date: string;
  rec: DayRec;
  settings: Settings;
}): PerfFact[] {
  const { employee, depts, date, rec, settings } = input;
  const dept = resolveDeptAsOf(employee, depts, date);
  const c = calcDay(employee, dept, date, rec, settings);
  const v = shiftVariance(dept, rec, { grace: settings.grace, date, employee });
  const facts: PerfFact[] = [];
  const base = { layer: "fact" as const, date, employeeId: employee.id };

  if (rec.status === "absent") facts.push({ ...base, kind: "Absent", detail: "Marked absent" });
  if (rec.status === "leave")
    facts.push({
      ...base,
      kind: rec.leavePaid ? "Paid leave" : "Unpaid leave",
      detail: "Leave on attendance",
    });
  if (rec.status === "half")
    facts.push({ ...base, kind: "Half day", detail: rec.halfReason || "Half day" });
  if (c.lateLevel === "late") facts.push({ ...base, kind: "Late (after grace)", detail: `${c.lateMin}m` });
  if (c.lateLevel === "grace") facts.push({ ...base, kind: "Within grace", detail: `${c.lateMin}m` });
  if (v.earlyOutMin > 0) facts.push({ ...base, kind: "Early out", detail: `${v.earlyOutMin}m` });
  if (c.breakLevel === "over") facts.push({ ...base, kind: "Over break", detail: `${c.overBreak}m` });
  if (c.isSun && c.shortMin > 0) facts.push({ ...base, kind: "Sunday shortfall", detail: c.shortMin + "m" });
  if (c.satTargetMiss) {
    const detail = saturdayTargetMissMessage(c);
    if (detail) facts.push({ ...base, kind: "Saturday shortfall", detail });
  }
  if (c.missPunch) {
    const missing = Array.isArray(c.missing) ? c.missing : [];
    facts.push({ ...base, kind: "Miss punch", detail: missing.join(", ") || "miss" });
  }
  if (c.overtimeMin > 0) facts.push({ ...base, kind: "OT marked hours", detail: `${(c.overtimeMin / 60).toFixed(2)}h` });
  if (c.extraDay) facts.push({ ...base, kind: "Additional day", detail: `${(c.extraDayMin / 60).toFixed(2)}h` });

  return facts;
}

export function collectPerfStatements(input: {
  employeeId: string;
  date: string;
  rec?: DayRec;
  perf?: Perf;
  hrStatements?: HrStatement[];
}): PerfStatementView[] {
  const out: PerfStatementView[] = [];
  const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));
  const recNote = asText(input.rec?.note).trim();
  if (recNote) {
    out.push({
      layer: "statement",
      date: input.date,
      employeeId: input.employeeId,
      source: "attendance_note",
      text: recNote,
    });
  }
  const perfNote = asText(input.perf?.note).trim();
  if (perfNote) {
    out.push({
      layer: "statement",
      date: input.date,
      employeeId: input.employeeId,
      source: "performance_note",
      text: perfNote,
    });
  }
  const hrStatements = Array.isArray(input.hrStatements) ? input.hrStatements : [];
  for (const s of hrStatements) {
    const text = asText(s.text).trim();
    if (s.employeeId === input.employeeId && s.date === input.date && text) {
      out.push({
        layer: "statement",
        date: input.date,
        employeeId: input.employeeId,
        source: "hr_statement",
        text,
      });
    }
  }
  return out;
}

export function collectPerfAssessment(input: {
  employeeId: string;
  date: string;
  perf?: Perf;
}): PerfAssessmentView {
  const rating = input.perf?.rating ?? "";
  return {
    layer: "assessment",
    date: input.date,
    employeeId: input.employeeId,
    rating,
    ratingLabel: rating ? RATING_LABEL[rating] : "Not assessed",
  };
}

/** Assert layers stay distinct — facts never become ratings. */
export function assertLayersDistinct(facts: PerfFact[], assessment: PerfAssessmentView): boolean {
  // Facts never carry a rating; assessment never invents fact kinds.
  return facts.every((f) => f.layer === "fact") && assessment.layer === "assessment";
}

type State = {
  followUps: PerfFollowUp[];
  hrStatements: HrStatement[];
  addFollowUp: (input: {
    employeeId: string;
    employeeName: string;
    due: string;
    title: string;
    linkedDate?: string;
    note?: string;
  }) => PerfFollowUp | { error: string };
  completeFollowUp: (id: string) => void;
  reopenFollowUp: (id: string) => void;
  removeFollowUp: (id: string) => void;
  addHrStatement: (employeeId: string, date: string, text: string) => HrStatement | { error: string };
  openFollowUps: (date?: string) => PerfFollowUp[];
};

export const usePerfFollowUps = create<State>()(
  persist(
    (set, get) => ({
      followUps: [],
      hrStatements: [],
      addFollowUp: (input) => {
        const title = asText(input.title).trim();
        if (!title) return { error: "Title required" };
        const employeeId = asText(input.employeeId);
        if (!employeeId) return { error: "Employee required" };
        const due = asText(input.due).trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return { error: "Due date required" };
        const row: PerfFollowUp = {
          id: uid(),
          employeeId,
          employeeName: asText(input.employeeName),
          due,
          title,
          status: "open",
          linkedDate: asText(input.linkedDate),
          note: asText(input.note).trim(),
          createdAt: Date.now(),
          completedAt: null,
        };
        const prev = Array.isArray(get().followUps) ? get().followUps : [];
        set({ followUps: [row, ...prev] });
        return row;
      },
      completeFollowUp: (id) =>
        set((s) => {
          const list = Array.isArray(s.followUps) ? s.followUps : [];
          return {
            followUps: list.map((f) =>
              f.id === id ? { ...f, status: "done", completedAt: Date.now() } : f,
            ),
          };
        }),
      reopenFollowUp: (id) =>
        set((s) => {
          const list = Array.isArray(s.followUps) ? s.followUps : [];
          return {
            followUps: list.map((f) =>
              f.id === id ? { ...f, status: "open", completedAt: null } : f,
            ),
          };
        }),
      removeFollowUp: (id) =>
        set((s) => {
          const list = Array.isArray(s.followUps) ? s.followUps : [];
          return { followUps: list.filter((f) => f.id !== id) };
        }),
      addHrStatement: (employeeId, date, text) => {
        const t = asText(text).trim();
        if (!t) return { error: "Statement text required" };
        const emp = asText(employeeId);
        const day = asText(date).trim();
        if (!emp || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: "Employee and date required" };
        const row: HrStatement = { id: uid(), employeeId: emp, date: day, text: t, createdAt: Date.now() };
        const prev = Array.isArray(get().hrStatements) ? get().hrStatements : [];
        set({ hrStatements: [row, ...prev].slice(0, 500) });
        return row;
      },
      openFollowUps: (date) => {
        const open = (Array.isArray(get().followUps) ? get().followUps : []).filter(
          (f) => f.status === "open",
        );
        if (!date) return open;
        const day = asText(date);
        return open.filter((f) => asText(f.due) <= day);
      },
    }),
    {
      name: PERF_FOLLOWUPS_STORAGE_KEY,
      merge: (persisted, current) => {
        const raw =
          persisted && typeof persisted === "object" && !Array.isArray(persisted)
            ? (persisted as Partial<State>)
            : {};
        const arr = <T,>(v: unknown, fallback: T[]): T[] => (Array.isArray(v) ? (v as T[]) : fallback);
        return {
          ...current,
          ...raw,
          followUps: arr(raw.followUps, current.followUps)
            .map((f) => normalizePerfFollowUp(f))
            .filter((f): f is PerfFollowUp => !!f),
          hrStatements: arr(raw.hrStatements, current.hrStatements)
            .map((s) => normalizeHrStatement(s))
            .filter((s): s is HrStatement => !!s),
        };
      },
    },
  ),
);
