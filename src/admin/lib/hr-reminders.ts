/**
 * HR Reminders — desk list for My HR Today.
 * Not push/email. Dedicated local key — never HR_SYNC_KEYS / banking.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";

export type HrReminderStatus = "open" | "done";

export type HrReminder = {
  id: string;
  title: string;
  due: string; // YYYY-MM-DD
  employeeId: string;
  employeeName: string;
  status: HrReminderStatus;
  note: string;
  createdAt: number;
  completedAt: number | null;
  /** Optional system-owned reminder key (dedupe across reloads). */
  systemKey?: string;
  /** Optional mission category for UI/audit filtering. */
  systemKind?: "attendance_prev_day" | "bank_to_accounting";
};

export const HR_REMINDERS_STORAGE_KEY = "hr-reminders-v1";

const uid = () => Math.random().toString(36).slice(2, 10);
const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

/** Coerce reminder scalars from corrupt local persist before due/title compares. */
export function normalizeHrReminder(raw: unknown): HrReminder | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Partial<HrReminder>;
  const id = asText(r.id).trim() || uid();
  const due = asText(r.due).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return null;
  const status: HrReminderStatus = r.status === "done" ? "done" : "open";
  const createdAt =
    typeof r.createdAt === "number" && Number.isFinite(r.createdAt)
      ? r.createdAt
      : Number.isFinite(Number(r.createdAt))
        ? Number(r.createdAt)
        : Date.now();
  const completedAt =
    r.completedAt == null
      ? null
      : typeof r.completedAt === "number" && Number.isFinite(r.completedAt)
        ? r.completedAt
        : Number.isFinite(Number(r.completedAt))
          ? Number(r.completedAt)
          : null;
  return {
    id,
    title: asText(r.title),
    due,
    employeeId: asText(r.employeeId),
    employeeName: asText(r.employeeName),
    status,
    note: asText(r.note),
    createdAt,
    completedAt: status === "done" ? completedAt : null,
    ...(asText(r.systemKey).trim() ? { systemKey: asText(r.systemKey).trim() } : {}),
    ...(r.systemKind === "attendance_prev_day" || r.systemKind === "bank_to_accounting"
      ? { systemKind: r.systemKind }
      : {}),
  };
}

type State = {
  reminders: HrReminder[];
  add: (input: {
    title: string;
    due: string;
    employeeId?: string;
    employeeName?: string;
    note?: string;
  }) => HrReminder | { error: string };
  addSystem: (input: {
    title: string;
    due: string;
    systemKey: string;
    systemKind: NonNullable<HrReminder["systemKind"]>;
    employeeId?: string;
    employeeName?: string;
    note?: string;
  }) => HrReminder | { error: string };
  complete: (id: string) => void;
  /** Complete open system mission(s) matching key. */
  completeBySystemKey: (systemKey: string) => number;
  reopen: (id: string) => void;
  remove: (id: string) => void;
  dueOnOrBefore: (date: string) => HrReminder[];
  openCount: (date: string) => number;
};

export const useHrReminders = create<State>()(
  persist(
    (set, get) => ({
      reminders: [],
      add: (input) => {
        const title = asText(input.title).trim();
        if (!title) return { error: "Title required" };
        const due = asText(input.due).trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return { error: "Due date required" };
        const employeeId = asText(input.employeeId);
        const prev = Array.isArray(get().reminders) ? get().reminders : [];
        const dup = prev.find(
          (r) =>
            r.status === "open" &&
            !r.systemKey &&
            asText(r.title).trim().toLowerCase() === title.toLowerCase() &&
            asText(r.due) === due &&
            asText(r.employeeId) === employeeId,
        );
        if (dup) return { error: "Open reminder already exists with same title/date." };
        const r: HrReminder = {
          id: uid(),
          title,
          due,
          employeeId,
          employeeName: asText(input.employeeName),
          status: "open",
          note: asText(input.note).trim(),
          createdAt: Date.now(),
          completedAt: null,
        };
        set({ reminders: [r, ...prev] });
        return r;
      },
      addSystem: (input) => {
        const systemKey = asText(input.systemKey).trim();
        if (!systemKey) return { error: "System key required" };
        const title = asText(input.title).trim();
        if (!title) return { error: "Title required" };
        const due = asText(input.due).trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return { error: "Due date required" };
        const prev = Array.isArray(get().reminders) ? get().reminders : [];
        const existing = prev.find((r) => asText(r.systemKey) === systemKey);
        if (existing) return existing;
        const next: HrReminder = {
          id: uid(),
          title,
          due,
          employeeId: asText(input.employeeId),
          employeeName: asText(input.employeeName),
          status: "open",
          note: asText(input.note).trim(),
          createdAt: Date.now(),
          completedAt: null,
          systemKey,
          systemKind: input.systemKind,
        };
        set({ reminders: [next, ...prev] });
        return next;
      },
      complete: (id) =>
        set((s) => {
          const list = Array.isArray(s.reminders) ? s.reminders : [];
          return {
            reminders: list.map((r) =>
              r.id === id ? { ...r, status: "done", completedAt: Date.now() } : r,
            ),
          };
        }),
      completeBySystemKey: (systemKey) => {
        const key = asText(systemKey).trim();
        if (!key) return 0;
        let n = 0;
        set((s) => {
          const list = Array.isArray(s.reminders) ? s.reminders : [];
          return {
            reminders: list.map((r) => {
              if (r.status !== "open" || asText(r.systemKey) !== key) return r;
              n += 1;
              return { ...r, status: "done" as const, completedAt: Date.now() };
            }),
          };
        });
        return n;
      },
      reopen: (id) =>
        set((s) => {
          const list = Array.isArray(s.reminders) ? s.reminders : [];
          return {
            reminders: list.map((r) =>
              r.id === id ? { ...r, status: "open", completedAt: null } : r,
            ),
          };
        }),
      remove: (id) =>
        set((s) => {
          const list = Array.isArray(s.reminders) ? s.reminders : [];
          return { reminders: list.filter((r) => r.id !== id) };
        }),
      dueOnOrBefore: (date) => {
        const list = Array.isArray(get().reminders) ? get().reminders : [];
        const day = asText(date);
        return list.filter((r) => r.status === "open" && asText(r.due) <= day);
      },
      openCount: (date) => get().dueOnOrBefore(date).length,
    }),
    {
      name: HR_REMINDERS_STORAGE_KEY,
      merge: (persisted, current) => {
        const raw =
          persisted && typeof persisted === "object" && !Array.isArray(persisted)
            ? (persisted as Partial<State>)
            : {};
        const list = Array.isArray(raw.reminders) ? raw.reminders : current.reminders;
        return {
          ...current,
          ...raw,
          reminders: list
            .map((r) => normalizeHrReminder(r))
            .filter((r): r is HrReminder => !!r),
        };
      },
    },
  ),
);

function toDateOnly(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(asText(value).trim());
  if (!m) return "";
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/** Previous calendar day in local time (not UTC ISO — avoids TZ day slip). */
function previousDate(date: string): string {
  const safe = toDateOnly(date);
  if (!safe) return "";
  const dt = new Date(`${safe}T12:00:00`);
  if (!Number.isFinite(dt.getTime())) return "";
  dt.setDate(dt.getDate() - 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

/** Complete bank-to-accounting missions for employees who now have bank profiles. */
export function completeBankMissionsForEmployees(completeEmployeeIds: Iterable<string>): number {
  const done = new Set(Array.from(completeEmployeeIds, (id) => asText(id).trim()).filter(Boolean));
  if (!done.size) return 0;
  const state = useHrReminders.getState();
  let n = 0;
  for (const r of Array.isArray(state.reminders) ? state.reminders : []) {
    if (
      r.status === "open" &&
      r.systemKind === "bank_to_accounting" &&
      done.has(asText(r.employeeId).trim())
    ) {
      state.complete(r.id);
      n += 1;
    }
  }
  return n;
}

export function buildDailyAttendanceReminder(date: string) {
  const day = toDateOnly(date);
  const prev = previousDate(day);
  return {
    title: `Mission: Enter attendance for ${prev || "previous day"}`,
    due: day,
    systemKey: `attendance-prev-day:${day}`,
    systemKind: "attendance_prev_day" as const,
    note: prev
      ? `Daily mission for ${day}: complete attendance entry for ${prev}.`
      : "Daily mission: complete yesterday attendance.",
  };
}

export function buildBankToAccountingReminder(input: {
  employeeId: string;
  employeeName: string;
  due: string;
}) {
  const employeeId = asText(input.employeeId).trim();
  const employeeName = asText(input.employeeName).trim() || "Employee";
  return {
    title: `Mission: Send ${employeeName} bank details to accounting`,
    due: toDateOnly(input.due),
    employeeId,
    employeeName,
    systemKey: `bank-to-accounting:${employeeId}`,
    systemKind: "bank_to_accounting" as const,
    note: `${employeeName} was added / still missing bank details. Complete bank profile and send details to accounting.`,
  };
}
