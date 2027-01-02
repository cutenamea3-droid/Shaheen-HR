import { create } from "zustand";
import { persist } from "zustand/middleware";
import seed from "@/admin/data/seed.json";
import { normalizeTasks, taskDoneDays } from "./normalize-tasks";
import { appendDeptAssignment } from "./shift-assignment";
import { emptyRec, type AttendanceWarningKind, type DayRec, type Dept, type Employee, type Perf, type Settings, type Task, type TeamMember, type LogEntry } from "./types";

const uid = () => Math.random().toString(36).slice(2, 10);

/** First-run defaults from attendance backup (used when localStorage key hr-attendance-v1 is empty). */
const seedData = seed as {
  depts: Dept[];
  employees: Employee[];
  records: Record<string, Record<string, DayRec>>;
  perf: Record<string, Record<string, Perf>>;
  tasks: Task[];
  settings: Settings;
  team: TeamMember[];
  logs: LogEntry[];
};

type State = {
  authed: boolean;
  depts: Dept[];
  employees: Employee[]; // array order = team order (1, 2, 3...)
  records: Record<string, Record<string, DayRec>>;
  perf: Record<string, Record<string, Perf>>;
  tasks: Task[];
  settings: Settings;
  team: TeamMember[];
  logs: LogEntry[];
  upsertMember: (m: TeamMember) => void;
  removeMember: (id: string) => void;
  addLog: (who: string, action: string) => void;
  setAuthed: (v: boolean) => void;
  upsertDept: (d: Dept) => void;
  removeDept: (id: string) => void;
  addEmployee: (e: Omit<Employee, "id">) => void;
  /** Pass `deptEffectiveFrom` (YYYY-MM-DD) with `deptId` to preserve shift history. */
  updateEmployee: (id: string, p: Partial<Employee> & { deptEffectiveFrom?: string }) => void;
  removeEmployee: (id: string) => void;
  moveEmployee: (id: string, toIndex: number) => void;
  setRec: (date: string, empId: string, p: Partial<DayRec>, replace?: boolean) => void;
  resetRec: (date: string, empId: string) => void;
  resetDay: (date: string) => void;
  setPerf: (date: string, empId: string, p: Partial<Perf>) => void;
  addTask: (t: Omit<Task, "id" | "done" | "doneDays">) => void;
  toggleTask: (id: string, day?: string) => void;
  removeTask: (id: string) => void;
  setSettings: (p: Partial<Settings>) => void;
};

const arrOf = <T,>(v: unknown, fallback: T[] = []): T[] => (Array.isArray(v) ? (v as T[]) : fallback);
const objOf = <T extends object>(v: unknown, fallback: T): T =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as T) : fallback;
const asText = (v: unknown): string => (v == null ? "" : typeof v === "string" ? v : String(v));

/** Coerce employee scalars from corrupt cloud/local persist before UI `.name` / joinMonth use. */
export function normalizeEmployee(raw: Partial<Employee> & Pick<Employee, "id">): Employee {
  const joinRaw = asText(raw.joinMonth);
  const joinMonth = /^\d{4}-\d{2}/.test(joinRaw)
    ? joinRaw.slice(0, 7)
    : new Date().toISOString().slice(0, 7);
  const opening =
    typeof raw.openingLeave === "number" && Number.isFinite(raw.openingLeave)
      ? raw.openingLeave
      : Number.isFinite(Number(raw.openingLeave))
        ? Number(raw.openingLeave)
        : 0;
  const email = asText(raw.email).trim().toLowerCase();
  const phone = asText(raw.phone).trim();
  return {
    id: asText(raw.id) || uid(),
    name: asText(raw.name),
    deptId: asText(raw.deptId),
    afterHours: Boolean(raw.afterHours),
    ...(raw.presentOnlyAttendance === true ? { presentOnlyAttendance: true } : {}),
    joinMonth,
    openingLeave: opening,
    ...(email ? { email } : {}),
    ...(phone ? { phone } : {}),
    ...(raw.inactive === true ? { inactive: true } : {}),
    ...(Array.isArray(raw.deptAssignments) ? { deptAssignments: raw.deptAssignments } : {}),
  };
}

/** Coerce team ACL row scalars before email/name compares. */
export function normalizeTeamMember(raw: Partial<TeamMember> & Pick<TeamMember, "id">): TeamMember {
  const role = raw.role === "admin" || raw.role === "standard" ? raw.role : "standard";
  return {
    id: asText(raw.id) || uid(),
    name: asText(raw.name),
    email: asText(raw.email).trim().toLowerCase(),
    role,
    active: raw.active !== false,
  };
}

/** Coerce department name/shift minutes from corrupt persist. */
export function normalizeDept(raw: Partial<Dept> & Pick<Dept, "id">): Dept {
  const asMin = (v: unknown, fallback: number): number => {
    if (v == null || v === "") return fallback;
    if (typeof v === "number" && Number.isFinite(v)) return v;
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  return {
    id: asText(raw.id) || uid(),
    name: asText(raw.name),
    start: asMin(raw.start, 540),
    end: asMin(raw.end, 1140),
  };
}

const asMinOrNull = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const asFinite = (v: unknown, fallback: number): number => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const asIsoOrNull = (v: unknown): string | null => {
  const s = asText(v).trim();
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** Coerce attendance DayRec scalars from corrupt cloud/local persist. */
export function normalizeDayRec(raw: unknown): DayRec {
  const base = emptyRec();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const r = raw as Partial<DayRec>;
  const status =
    r.status === "present" ||
    r.status === "leave" ||
    r.status === "absent" ||
    r.status === "half" ||
    r.status === "company_off" ||
    r.status === "comp_off"
      ? r.status
      : "present";
  const otMode = r.otMode === "custom" ? "custom" : "auto";
  const entryMode = r.entryMode === "manual_override" ? "manual_override" : "automatic";
  const overrideAt =
    typeof r.overrideAt === "number" && Number.isFinite(r.overrideAt)
      ? r.overrideAt
      : Number.isFinite(Number(r.overrideAt))
        ? Number(r.overrideAt)
        : undefined;
  const provisionalAt =
    typeof r.provisionalAt === "number" && Number.isFinite(r.provisionalAt)
      ? r.provisionalAt
      : Number.isFinite(Number(r.provisionalAt))
        ? Number(r.provisionalAt)
        : undefined;
  const provisionalOriginalStatus =
    r.provisionalOriginalStatus === "present" ||
    r.provisionalOriginalStatus === "leave" ||
    r.provisionalOriginalStatus === "absent" ||
    r.provisionalOriginalStatus === "half" ||
    r.provisionalOriginalStatus === "company_off" ||
    r.provisionalOriginalStatus === "comp_off"
      ? r.provisionalOriginalStatus
      : undefined;
  const reconciliationStatus =
    r.reconciliationStatus === "pending" ||
    r.reconciliationStatus === "reconciled" ||
    r.reconciliationStatus === "needs_review"
      ? r.reconciliationStatus
      : undefined;
  return {
    status,
    in: asMinOrNull(r.in),
    bin: asMinOrNull(r.bin),
    bout: asMinOrNull(r.bout),
    out: asMinOrNull(r.out),
    noBreak: Boolean(r.noBreak),
    otMarked: Boolean(r.otMarked),
    otMode,
    otHours: asFinite(r.otHours, 0),
    extraHours: asMinOrNull(r.extraHours),
    ...(r.doubleShift != null ? { doubleShift: Boolean(r.doubleShift) } : {}),
    ...(r.extraMarked != null ? { extraMarked: Boolean(r.extraMarked) } : {}),
    leavePaid: r.leavePaid !== false,
    ...(status === "present" && r.presentOnly === true ? { presentOnly: true } : {}),
    ...(status === "leave" && r.leavePaid !== false && typeof r.leavePaidFromMonth === "string" &&
      /^(?:opening|\d{4}-(?:0[1-9]|1[0-2]))$/.test(r.leavePaidFromMonth)
      ? { leavePaidFromMonth: r.leavePaidFromMonth } : {}),
    ...(status === "leave" && r.leavePaid !== false && asText(r.leaveEmergencyReason).trim()
      ? { leaveEmergencyReason: asText(r.leaveEmergencyReason).trim() } : {}),
    halfReason: asText(r.halfReason),
    note: asText(r.note),
    entryMode,
    ...(r.originalIn !== undefined ? { originalIn: asMinOrNull(r.originalIn) } : {}),
    ...(r.originalBin !== undefined ? { originalBin: asMinOrNull(r.originalBin) } : {}),
    ...(r.originalBout !== undefined ? { originalBout: asMinOrNull(r.originalBout) } : {}),
    ...(r.originalOut !== undefined ? { originalOut: asMinOrNull(r.originalOut) } : {}),
    ...(r.punchInAt !== undefined ? { punchInAt: asIsoOrNull(r.punchInAt) } : {}),
    ...(r.punchOutAt !== undefined ? { punchOutAt: asIsoOrNull(r.punchOutAt) } : {}),
    ...(r.originalPunchInAt !== undefined
      ? { originalPunchInAt: asIsoOrNull(r.originalPunchInAt) }
      : {}),
    ...(r.originalPunchOutAt !== undefined
      ? { originalPunchOutAt: asIsoOrNull(r.originalPunchOutAt) }
      : {}),
    ...(r.overrideReason != null ? { overrideReason: asText(r.overrideReason) } : {}),
    ...(r.overrideBy != null ? { overrideBy: asText(r.overrideBy) } : {}),
    ...(overrideAt != null ? { overrideAt } : {}),
    ...(r.verifiedWorkedHours !== undefined
      ? {
          verifiedWorkedHours:
            r.verifiedWorkedHours == null || r.verifiedWorkedHours === ("" as unknown)
              ? null
              : asFinite(r.verifiedWorkedHours, 0),
        }
      : {}),
    ...(r.hrVerified != null ? { hrVerified: Boolean(r.hrVerified) } : {}),
    ...(Array.isArray(r.resolvedWarnings)
      ? {
          resolvedWarnings: r.resolvedWarnings.filter((k): k is AttendanceWarningKind =>
            ["late", "early_out", "early_start", "miss_punch", "short", "break_over"].includes(
              String(k),
            ),
          ),
        }
      : {}),
    ...(r.holidayWorked != null ? { holidayWorked: Boolean(r.holidayWorked) } : {}),
    ...(typeof r.companyHolidayId === "string" && r.companyHolidayId &&
      (status === "company_off" || r.holidayAdditionalDay === true && (status === "present" || status === "half"))
      ? { companyHolidayId: r.companyHolidayId } : {}),
    ...(r.holidayAdditionalDay === true && r.holidayWorked === true &&
      (status === "present" || status === "half") ? { holidayAdditionalDay: true } : {}),
    ...(r.provisional != null ? { provisional: Boolean(r.provisional) } : {}),
    ...(r.provisionalBy != null ? { provisionalBy: asText(r.provisionalBy) } : {}),
    ...(provisionalAt != null ? { provisionalAt } : {}),
    ...(r.provisionalReason != null ? { provisionalReason: asText(r.provisionalReason) } : {}),
    ...(provisionalOriginalStatus != null ? { provisionalOriginalStatus } : {}),
    ...(reconciliationStatus != null ? { reconciliationStatus } : {}),
  };
}

/** Coerce performance rating/note from corrupt persist. */
export function normalizePerf(raw: unknown): Perf {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { rating: "", note: "" };
  const p = raw as Partial<Perf>;
  const r = asText(p.rating);
  const rating = (
    r === "excellent" || r === "good" || r === "average" || r === "needs" || r === "poor" ? r : ""
  ) as Perf["rating"];
  return { rating, note: asText(p.note) };
}

function healDayTree(
  raw: unknown,
  fallback: Record<string, Record<string, DayRec>>,
): Record<string, Record<string, DayRec>> {
  const src =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : (fallback as Record<string, unknown>);
  const out: Record<string, Record<string, DayRec>> = {};
  for (const [date, day] of Object.entries(src)) {
    if (!day || typeof day !== "object" || Array.isArray(day)) continue;
    const healed: Record<string, DayRec> = {};
    for (const [empId, rec] of Object.entries(day as Record<string, unknown>)) {
      healed[asText(empId) || empId] = normalizeDayRec(rec);
    }
    out[asText(date) || date] = healed;
  }
  return out;
}

function healPerfTree(
  raw: unknown,
  fallback: Record<string, Record<string, Perf>>,
): Record<string, Record<string, Perf>> {
  const src =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : (fallback as Record<string, unknown>);
  const out: Record<string, Record<string, Perf>> = {};
  for (const [date, day] of Object.entries(src)) {
    if (!day || typeof day !== "object" || Array.isArray(day)) continue;
    const healed: Record<string, Perf> = {};
    for (const [empId, p] of Object.entries(day as Record<string, unknown>)) {
      healed[asText(empId) || empId] = normalizePerf(p);
    }
    out[asText(date) || date] = healed;
  }
  return out;
}

/** Slice of attendance state that cloud sync / persist must heal before UI mounts. */
export type HrHealable = {
  depts: Dept[];
  employees: Employee[];
  records: Record<string, Record<string, DayRec>>;
  perf: Record<string, Record<string, Perf>>;
  tasks: Task[];
  settings: Settings;
  team: TeamMember[];
  logs: LogEntry[];
};

/**
 * Same coerce path as zustand persist `merge` — use for cloud `setState` too.
 * Tasks-only heal left holey employees / null settings that crash My HR Today.
 */
export function healHrBlob(
  raw: Record<string, unknown> | Partial<HrHealable>,
  fallback: HrHealable = {
    depts: seedData.depts,
    employees: seedData.employees,
    records: seedData.records,
    perf: seedData.perf,
    tasks: seedData.tasks,
    settings: seedData.settings,
    team: seedData.team,
    logs: seedData.logs,
  },
): HrHealable {
  const arr = <T,>(v: unknown, fb: T[]): T[] => (Array.isArray(v) ? (v as T[]) : fb);
  const obj = <T extends object>(v: unknown, fb: T): T =>
    v && typeof v === "object" && !Array.isArray(v) ? (v as T) : fb;
  const settingsRaw = obj(raw.settings, fallback.settings);
  return {
    tasks: normalizeTasks(arr(raw.tasks, fallback.tasks)),
    employees: arr(raw.employees, fallback.employees)
      .filter((e): e is Employee => !!e && typeof e === "object" && !Array.isArray(e))
      .map((e) => normalizeEmployee(e as Employee)),
    team: arr(raw.team, fallback.team)
      .filter((m): m is TeamMember => !!m && typeof m === "object" && !Array.isArray(m))
      .map((m) => normalizeTeamMember(m as TeamMember)),
    depts: arr(raw.depts, fallback.depts)
      .filter((d): d is Dept => !!d && typeof d === "object" && !Array.isArray(d))
      .map((d) => normalizeDept(d as Dept)),
    logs: arr(raw.logs, fallback.logs)
      .filter((l): l is LogEntry => !!l && typeof l === "object" && !Array.isArray(l))
      .map((l) => ({
        ...l,
        id: asText((l as LogEntry).id) || uid(),
        who: asText((l as LogEntry).who),
        action: asText((l as LogEntry).action),
        at:
          typeof (l as LogEntry).at === "number" && Number.isFinite((l as LogEntry).at)
            ? (l as LogEntry).at
            : Number.isFinite(Number((l as LogEntry).at))
              ? Number((l as LogEntry).at)
              : Date.now(),
      })),
    records: healDayTree(raw.records, fallback.records),
    perf: healPerfTree(raw.perf, fallback.perf),
    settings: {
      ...settingsRaw,
      company: asText(settingsRaw.company),
      grace: asFinite(settingsRaw.grace, fallback.settings.grace),
      breakMin: asFinite(settingsRaw.breakMin, fallback.settings.breakMin),
      breakLeeway: asFinite(settingsRaw.breakLeeway, fallback.settings.breakLeeway),
      satTargetHours: asFinite(settingsRaw.satTargetHours, fallback.settings.satTargetHours),
      overpay: Boolean(settingsRaw.overpay),
      machineTimeZone:
        typeof settingsRaw.machineTimeZone === "string" && settingsRaw.machineTimeZone.trim()
          ? settingsRaw.machineTimeZone.trim()
          : fallback.settings.machineTimeZone ?? "America/Los_Angeles",
      temporaryMonthEndEnabled: Boolean(
        (settingsRaw as Settings).temporaryMonthEndEnabled ??
          fallback.settings.temporaryMonthEndEnabled ??
          false,
      ),
    },
  };
}

export const useApp = create<State>()(
  persist(
    (set) => ({
      authed: false,
      depts: seedData.depts,
      employees: seedData.employees,
      records: seedData.records,
      perf: seedData.perf,
      tasks: seedData.tasks,
      settings: seedData.settings,
      team: seedData.team,
      logs: seedData.logs,
      upsertMember: (m) =>
        set((s) => {
          const team = arrOf<TeamMember>(s.team);
          const next = normalizeTeamMember(m);
          return {
            team: team.some((x) => x.id === next.id)
              ? team.map((x) => (x.id === next.id ? next : x))
              : [...team, next],
          };
        }),
      removeMember: (id) => set((s) => ({ team: arrOf<TeamMember>(s.team).filter((m) => m.id !== id) })),
      addLog: (who, action) =>
        set((s) => {
          const logs = arrOf<LogEntry>(s.logs);
          const now = Date.now();
          const whoText = asText(who);
          const actionText = asText(action);
          const top = logs[0];
          // merge repeated edits of the same kind within one minute
          if (top && top.who === whoText && top.action === actionText && now - top.at < 60_000)
            return { logs: [{ ...top, at: now, count: (top.count ?? 1) + 1 }, ...logs.slice(1)] };
          return { logs: [{ id: uid(), at: now, who: whoText, action: actionText }, ...logs].slice(0, 500) };
        }),
      setAuthed: (authed) => set({ authed }),
      upsertDept: (d) =>
        set((s) => {
          const depts = arrOf<Dept>(s.depts);
          const next = normalizeDept(d);
          return {
            depts: depts.some((x) => x.id === next.id)
              ? depts.map((x) => (x.id === next.id ? next : x))
              : [...depts, next],
          };
        }),
      removeDept: (id) => set((s) => ({ depts: arrOf<Dept>(s.depts).filter((d) => d.id !== id) })),
      addEmployee: (e) =>
        set((s) => {
          const id = uid();
          const base = normalizeEmployee({ ...e, id });
          const effectiveFrom = `${base.joinMonth}-01`;
          const emp: Employee = {
            ...base,
            deptAssignments:
              Array.isArray(e.deptAssignments) && e.deptAssignments.length
                ? e.deptAssignments
                : [{ deptId: base.deptId, effectiveFrom }],
          };
          return { employees: [...arrOf<Employee>(s.employees), emp] };
        }),
      updateEmployee: (id, p) =>
        set((s) => ({
          employees: arrOf<Employee>(s.employees).map((e) => {
            if (e.id !== id) return e;
            const { deptEffectiveFrom, ...rest } = p;
            if (rest.deptId != null && rest.deptId !== e.deptId) {
              const effectiveFrom =
                typeof deptEffectiveFrom === "string" && /^\d{4}-\d{2}-\d{2}$/.test(deptEffectiveFrom)
                  ? deptEffectiveFrom
                  : new Date().toISOString().slice(0, 10);
              const hist = appendDeptAssignment(e, asText(rest.deptId), effectiveFrom);
              return normalizeEmployee({ ...e, ...rest, ...hist, id: e.id });
            }
            return normalizeEmployee({ ...e, ...rest, id: e.id });
          }),
        })),
      removeEmployee: (id) =>
        set((s) => ({ employees: arrOf<Employee>(s.employees).filter((e) => e.id !== id) })),
      moveEmployee: (id, to) =>
        set((s) => {
          const list = [...arrOf<Employee>(s.employees)];
          const from = list.findIndex((e) => e.id === id);
          if (from < 0) return s;
          const it = list.splice(from, 1)[0]!;
          list.splice(Math.max(0, Math.min(list.length, to)), 0, it);
          return { employees: list };
        }),
      setRec: (date, empId, p, replace) =>
        set((s) => {
          const records = objOf(s.records, {} as State["records"]);
          const day = records[date] ?? {};
          const merged = normalizeDayRec(replace ? p : { ...(day[empId] ?? emptyRec()), ...p });
          return { records: { ...records, [date]: { ...day, [empId]: merged } } };
        }),
      resetRec: (date, empId) =>
        set((s) => {
          const records = objOf(s.records, {} as State["records"]);
          const day = { ...(records[date] ?? {}) };
          delete day[empId];
          return { records: { ...records, [date]: day } };
        }),
      resetDay: (date) =>
        set((s) => {
          const r = { ...objOf(s.records, {} as State["records"]) };
          delete r[date];
          return { records: r };
        }),
      setPerf: (date, empId, p) =>
        set((s) => {
          const perf = objOf(s.perf, {} as State["perf"]);
          const day = perf[date] ?? {};
          const merged = normalizePerf({ ...(day[empId] ?? { rating: "", note: "" }), ...p });
          return { perf: { ...perf, [date]: { ...day, [empId]: merged } } };
        }),
      addTask: (t) =>
        set((s) => ({
          tasks: [...normalizeTasks(s.tasks), { ...t, id: uid(), done: false, doneDays: [] }],
        })),
      toggleTask: (id, day) =>
        set((s) => ({
          tasks: normalizeTasks(s.tasks).map((t) => {
            if (t.id !== id) return t;
            if (t.kind === "dated") return { ...t, done: !t.done };
            const days = taskDoneDays(t);
            const has = days.includes(day!);
            return { ...t, doneDays: has ? days.filter((d) => d !== day) : [...days, day!] };
          }),
        })),
      removeTask: (id) => set((s) => ({ tasks: normalizeTasks(s.tasks).filter((t) => t.id !== id) })),
      setSettings: (p) =>
        set((s) => {
          const base = objOf(s.settings, seedData.settings);
          const next = { ...base, ...p };
          if ("company" in p) next.company = asText(p.company);
          for (const k of ["grace", "breakMin", "breakLeeway", "satTargetHours"] as const) {
            if (k in p) next[k] = asFinite(p[k], base[k]);
          }
          if ("overpay" in p) next.overpay = Boolean(p.overpay);
          if ("temporaryMonthEndEnabled" in p) next.temporaryMonthEndEnabled = Boolean(p.temporaryMonthEndEnabled);
          if ("machineTimeZone" in p) {
            const tz = asText(p.machineTimeZone).trim();
            next.machineTimeZone = tz || "America/Los_Angeles";
          }
          return { settings: next };
        }),
    }),
    {
      name: "hr-attendance-v1",
      // Heal legacy / cloud blobs (tasks, employees, settings, …) before UI mounts.
      merge: (persisted, current) => {
        const p =
          persisted && typeof persisted === "object" && !Array.isArray(persisted)
            ? (persisted as Partial<State>)
            : {};
        const healed = healHrBlob(p as Record<string, unknown>, {
          depts: current.depts,
          employees: current.employees,
          records: current.records,
          perf: current.perf,
          tasks: current.tasks,
          settings: current.settings,
          team: current.team,
          logs: current.logs,
        });
        return { ...current, ...p, ...healed };
      },
    },
  ),
);

/** Resolves after zustand persist has rehydrated from localStorage (or immediately if already done). */
export function whenAttendanceHydrated(): Promise<void> {
  const api = useApp.persist;
  if (api.hasHydrated()) return Promise.resolve();
  return new Promise((resolve) => {
    const unsub = api.onFinishHydration(() => {
      unsub();
      resolve();
    });
  });
}
