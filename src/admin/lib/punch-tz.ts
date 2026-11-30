/**
 * Machine punch timezone helpers for Admin Attendance.
 * Device / work-location punches are interpreted in settings.machineTimeZone
 * (default America/Los_Angeles — USA ZKBioLink machine time).
 * Stores unambiguous ISO timestamps when a full date+time is available;
 * clock minutes remain the source of truth for existing calc.
 */

export const DEFAULT_MACHINE_TZ = "America/Los_Angeles";

const ALLOWED_TZ = new Set([
  "America/Los_Angeles",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "Asia/Karachi",
  "UTC",
]);

export function normalizeMachineTimeZone(raw: unknown): string {
  const s = raw == null ? "" : typeof raw === "string" ? raw : String(raw);
  const t = s.trim();
  if (ALLOWED_TZ.has(t)) return t;
  return DEFAULT_MACHINE_TZ;
}

/** Minutes after midnight (0..1439) from a Date in the given IANA zone. */
export function minutesInTimeZone(date: Date, timeZone: string): number {
  const tz = normalizeMachineTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return ((h * 60 + m) % 1440 + 1440) % 1440;
}

/** YYYY-MM-DD calendar date in the given zone. */
export function dateIsoInTimeZone(date: Date, timeZone: string): string {
  const tz = normalizeMachineTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value ?? "1970";
  const mo = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${mo}-${d}`;
}

/**
 * Build an unambiguous ISO instant for attendance calendar `dateISO` + clock minutes
 * in the machine timezone (wall clock on that work date).
 */
export function punchInstantIso(
  dateISO: string,
  minutes: number | null | undefined,
  timeZone: string,
): string | null {
  if (minutes == null || !Number.isFinite(minutes)) return null;
  const day = typeof dateISO === "string" ? dateISO : String(dateISO);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const tz = normalizeMachineTimeZone(timeZone);
  const t = ((Math.trunc(minutes) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(t / 60)).padStart(2, "0");
  const mm = String(t % 60).padStart(2, "0");
  // Resolve wall time in tz → UTC via iterative offset probe (no deps).
  const guess = Date.parse(`${day}T${hh}:${mm}:00Z`);
  if (!Number.isFinite(guess)) return null;
  let utc = guess;
  for (let i = 0; i < 3; i++) {
    const asLocal = minutesInTimeZone(new Date(utc), tz);
    const want = t;
    const deltaMin = want - asLocal;
    // Also correct calendar-day drift across TZ offset.
    const localDay = dateIsoInTimeZone(new Date(utc), tz);
    let dayDelta = 0;
    if (localDay < day) dayDelta = 1;
    else if (localDay > day) dayDelta = -1;
    utc += (deltaMin + dayDelta * 1440) * 60_000;
  }
  return new Date(utc).toISOString();
}

export type ParsedMachinePunch = {
  minutes: number | null;
  /** ISO instant when paste included a date or we can attach attendance date. */
  at: string | null;
  /** Calendar day in machine TZ when paste included a full timestamp. */
  dateISO: string | null;
};

/**
 * Parse ZKBioLink-style pastes:
 * - "5:59 AM", "17:02", "05:59:12" → minutes only
 * - "2026-10-21 22:00", "10/21/2026 10:00 PM", ISO → minutes + ISO in machine TZ
 */
export function parseMachinePunch(
  raw: unknown,
  opts?: { timeZone?: string; attendanceDate?: string },
): ParsedMachinePunch {
  const empty: ParsedMachinePunch = { minutes: null, at: null, dateISO: null };
  if (raw == null) return empty;
  const s = (typeof raw === "string" ? raw : String(raw)).trim();
  if (!s) return empty;
  const tz = normalizeMachineTimeZone(opts?.timeZone);

  // Naive "YYYY-MM-DD HH:MM[:SS] [AM|PM]" — wall clock in machine TZ (not UTC Date.parse).
  const naive = s.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2})[:.](\d{2})(?::\d{2})?\s*([ap])?\.?\s*m?$/i,
  );
  if (naive) {
    const y = naive[1]!;
    const mo = String(+naive[2]!).padStart(2, "0");
    const d = String(+naive[3]!).padStart(2, "0");
    let h = +naive[4]!;
    const min = +naive[5]!;
    const ap = naive[6]?.toLowerCase();
    if (min > 59 || h > 23) return empty;
    if (ap === "p" && h < 12) h += 12;
    if (ap === "a" && h === 12) h = 0;
    if (!ap && h > 23) return empty;
    const minutes = h * 60 + min;
    const dateISO = `${y}-${mo}-${d}`;
    const at = punchInstantIso(dateISO, minutes, tz);
    return { minutes, at, dateISO };
  }

  // True ISO with offset / Z — interpret absolute instant, then project into machine TZ.
  const looksIso = /\d{4}-\d{2}-\d{2}T/.test(s) && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(s);
  if (looksIso) {
    const ms = Date.parse(s);
    if (Number.isFinite(ms)) {
      const d = new Date(ms);
      return {
        minutes: minutesInTimeZone(d, tz),
        at: d.toISOString(),
        dateISO: dateIsoInTimeZone(d, tz),
      };
    }
  }

  // Clock-only — same rules as calc.parseTime
  const m = s.toLowerCase().match(/(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([ap])?\.?\s*m?/);
  if (!m) return empty;
  let h = +m[1]!;
  const min = +m[2]!;
  if (min > 59 || h > 23) return empty;
  if (m[3] === "p" && h < 12) h += 12;
  if (m[3] === "a" && h === 12) h = 0;
  const minutes = h * 60 + min;
  const attendanceDate = opts?.attendanceDate;
  const at =
    attendanceDate && /^\d{4}-\d{2}-\d{2}$/.test(attendanceDate)
      ? punchInstantIso(attendanceDate, minutes, tz)
      : null;
  return { minutes, at, dateISO: attendanceDate ?? null };
}

export const MACHINE_TZ_OPTIONS: { value: string; label: string }[] = [
  { value: "America/Los_Angeles", label: "USA Pacific (Los Angeles)" },
  { value: "America/Denver", label: "USA Mountain" },
  { value: "America/Chicago", label: "USA Central" },
  { value: "America/New_York", label: "USA Eastern" },
  { value: "Asia/Karachi", label: "Pakistan (Karachi)" },
  { value: "UTC", label: "UTC" },
];
