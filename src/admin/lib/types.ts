export type Dept = { id: string; name: string; start: number; end: number };

export const isOfficeBoyDept = (dept?: Dept): boolean =>
  dept?.name.trim().toLowerCase() === "office boy";

/** Historical department/shift assignment — Late/Early resolve as-of attendance date. */
export type DeptAssignment = {
  deptId: string;
  /** YYYY-MM-DD inclusive start for this assignment. */
  effectiveFrom: string;
};

export type Employee = {
  id: string;
  name: string;
  deptId: string;
  afterHours: boolean;
  presentOnlyAttendance?: boolean;
  joinMonth: string; // YYYY-MM, leave accrual starts here
  openingLeave: number; // saved paid leaves carried in
  /** Optional contact — Admin Directory side card / Team (app_state employees). */
  email?: string;
  /** Optional contact phone — Admin Directory side card / Team. */
  phone?: string;
  /**
   * Soft-delete for Directory / Team. When true, employee stays in
   * `employees` (and app_state) so attendance history + sync stay intact —
   * never wipe records/perf by removing the row.
   */
  inactive?: boolean;
  /**
   * Optional history of department (shift) assignments.
   * When missing, `deptId` is treated as current (seeded from joinMonth-01).
   * Changing department appends — never rewrites prior effective dates.
   */
  deptAssignments?: DeptAssignment[];
};
export type Status = "present" | "leave" | "absent" | "half" | "company_off" | "comp_off";
/** Automatic = ZKBioLink/calc; Manual Override = HR-verified totals (re-import must not overwrite). */
export type EntryMode = "automatic" | "manual_override";
/** Schedule / punch warnings HR may explicitly resolve under Manual Attendance. */
export type AttendanceWarningKind =
  "late" | "early_out" | "early_start" | "miss_punch" | "short" | "break_over";
export type DayRec = {
  status: Status;
  in: number | null;
  bin: number | null;
  bout: number | null;
  out: number | null;
  noBreak: boolean;
  otMarked: boolean;
  otMode: "auto" | "custom";
  otHours: number;
  extraHours: number | null; // custom hours for an additional day
  doubleShift?: boolean; // after-hours: stayed past normal shift, extra time counts as additional day
  extraMarked?: boolean; // HR manually marks any day as an additional day
  leavePaid: boolean;
  presentOnly?: boolean;
  leavePaidFromMonth?: string | null;
  leaveEmergencyReason?: string | null;
  halfReason: string;
  note: string;
  /** Default automatic when missing (legacy records). */
  entryMode?: EntryMode;
  /** Machine punches preserved when Manual Override edits verified in/out. */
  originalIn?: number | null;
  originalBin?: number | null;
  originalBout?: number | null;
  originalOut?: number | null;
  /** Unambiguous machine instants (ISO UTC) when known. */
  punchInAt?: string | null;
  punchOutAt?: string | null;
  originalPunchInAt?: string | null;
  originalPunchOutAt?: string | null;
  overrideReason?: string;
  overrideBy?: string;
  overrideAt?: number;
  /**
   * Total verified working hours (decimal) under Manual Attendance.
   * NOT overtime — drives dashboard/reports/payroll worked minutes when set.
   */
  verifiedWorkedHours?: number | null;
  /** HR Verified badge — approved Manual Attendance result. */
  hrVerified?: boolean;
  /** Warnings HR explicitly resolved (original findings stay in audit / originals). */
  resolvedWarnings?: AttendanceWarningKind[];
  /**
   * Present on an approved company holiday with real/verified work.
   * Earns at most one compensatory credit per holiday event (not per midnight cross).
   */
  holidayWorked?: boolean;
  /** Links an automatically entered paid holiday or an explicitly confirmed call-in. */
  companyHolidayId?: string | null;
  holidayAdditionalDay?: boolean;
  /**
   * Temporary Month-End provisional Present — counts for salary prep, not finalized.
   */
  provisional?: boolean;
  provisionalBy?: string;
  provisionalAt?: number;
  provisionalReason?: string;
  /** Status before provisional was applied (audit). */
  provisionalOriginalStatus?: Status;
  /** pending | reconciled | needs_review */
  reconciliationStatus?: "pending" | "reconciled" | "needs_review";
};
export type Rating = "excellent" | "good" | "average" | "needs" | "poor";
export type Perf = { rating: Rating | ""; note: string };
export type Task = {
  id: string;
  title: string;
  kind: "dated" | "daily";
  due: string; // YYYY-MM-DD (dated) or start date (daily)
  done: boolean; // dated only
  doneDays: string[]; // daily only
};
export type Settings = {
  company: string;
  grace: number;
  breakMin: number;
  breakLeeway: number;
  satTargetHours: number;
  overpay: boolean;
  /**
   * IANA zone for ZKBioLink / device punch interpretation.
   * Default America/Los_Angeles (USA machine time). Optional Asia/Karachi for work-location.
   */
  machineTimeZone?: string;
  /**
   * Optional Temporary Month-End Attendance — OFF by default.
   * When ON, HR may mark selected employees Present — Provisional.
   */
  temporaryMonthEndEnabled?: boolean;
};

export const emptyRec = (): DayRec => ({
  status: "present",
  in: null,
  bin: null,
  bout: null,
  out: null,
  noBreak: false,
  otMarked: false,
  otMode: "auto",
  otHours: 0,
  extraHours: null,
  leavePaid: true,
  halfReason: "",
  note: "",
});

export const RATING_LABEL: Record<Rating, string> = {
  excellent: "Excellent",
  good: "Good",
  average: "Average",
  needs: "Needs improvement",
  poor: "Poor",
};

export type Role = "admin" | "standard";
export type TeamMember = { id: string; name: string; email: string; role: Role; active: boolean };
export type LogEntry = { id: string; at: number; who: string; action: string; count?: number };
