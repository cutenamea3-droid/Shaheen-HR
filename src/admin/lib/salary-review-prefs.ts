/**
 * UI-only prefs for Monthly Salary Review — never synced to cloud.
 */
const KEY = "hr-salary-review-prefs-v1";

export type SalaryReviewPrefs = {
  lastMonth?: string;
};

function read(): SalaryReviewPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const o = JSON.parse(raw) as SalaryReviewPrefs;
    return o && typeof o === "object" && !Array.isArray(o) ? o : {};
  } catch {
    return {};
  }
}

function write(p: SalaryReviewPrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* ignore quota */
  }
}

export function loadSalaryReviewMonth(fallback: string): string {
  const m = read().lastMonth;
  return m && /^\d{4}-\d{2}$/.test(m) ? m : fallback;
}

export function saveSalaryReviewMonth(month: string) {
  const m = (month || "").slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(m)) return;
  write({ ...read(), lastMonth: m });
}

/** First absent / unpaid-leave day in month for an employee (for Attendance deep-link). */
export function firstUnpaidOrAbsentDay(
  employeeId: string,
  month: string,
  records: Record<string, Record<string, { status?: string; leavePaid?: boolean } | undefined>>,
): string | null {
  const ym = month.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(ym)) return null;
  const [y, mo] = ym.split("-").map(Number) as [number, number];
  const dim = new Date(y, mo, 0).getDate();
  for (let d = 1; d <= dim; d++) {
    const date = `${ym}-${String(d).padStart(2, "0")}`;
    const r = records[date]?.[employeeId];
    if (!r) continue;
    if (r.status === "absent") return date;
    if (r.status === "leave" && r.leavePaid === false) return date;
  }
  return null;
}
