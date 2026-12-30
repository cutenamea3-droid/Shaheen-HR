export const categories = ["HR", "Driver Compliance", "Administration", "Dashboard Maintenance"] as const;
export const priorities = ["Critical", "High", "Normal", "Low"] as const;
export const stages = ["Finding identified", "Employee contacted", "Explanation received", "Action taken", "Escalated to management", "Resolved"] as const;
export const statuses = ["Pending", "In Progress", "Completed", "Awaiting Response", "Not Applicable"] as const;
export const recurrences = ["Daily", "Weekly", "Monthly", "Specific days", "Custom date", "One-time task"] as const;
export type Category = typeof categories[number];
export type Priority = typeof priorities[number];
export type Status = typeof statuses[number];
export type Kind = typeof recurrences[number];
export type Stage = typeof stages[number];
export type Scope = "hr" | "driver";
export type ShiftSettings = { zone: string; start: string; end: string; days: number[]; holidays: string[] };
export type Template = {
  id: string; name: string; category: Category; description: string; priority: Priority;
  kind: Kind; date: string; time: string; days: number[]; since: string; archived?: boolean;
  action?: "report" | "finding"; target?: string;
};
export type HistoryEntry = { at: string; event: string; note: string; stage?: Stage };
export type WorkItem = {
  id: string; name: string; category: Category; description: string; priority: Priority;
  day: string; due: string; status: Status; notes: string; completedAt?: string;
  action?: "report" | "finding"; target?: string; sourceKey?: string; sourceCleared?: boolean;
  history: HistoryEntry[]; recurrence?: Kind;
};
export type Source = Pick<WorkItem, "name" | "category" | "description" | "priority" | "day" | "due"> &
  Partial<Pick<WorkItem, "action" | "target">> & { key: string };
export type Totals = {
  assigned: number; completed: number; missed: number; overdue: number; onTime: number;
  awaiting: number; followUps: number;
};
export type Review = {
  day: string; at: string; reason: string; unfinished: string[]; totals: Totals;
  exceptions?: { taskId: string; taskName: string; reason: string }[];
};
export type AccountData = {
  enabledFrom: string; settings: ShiftSettings; templates: Record<string, Template>;
  work: Record<string, WorkItem>; reviews: Record<string, Review[]>; snoozeUntil: number;
};
export const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const validDayPattern = /^\d{4}-\d{2}-\d{2}$/;

export function validDay(day: string) {
  const date = new Date(day + "T00:00:00Z");
  return validDayPattern.test(day) && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

export function moveDay(day: string, count: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export function weekday(day: string) {
  return new Date(day + "T00:00:00Z").getUTCDay();
}

const formatters = new Map<string, Intl.DateTimeFormat>();

export function clockAt(now: number, zone: string) {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    formatters.set(zone, formatter);
  }
  const parts = formatter.formatToParts(now);
  const take = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value;
  return { day: `${take("year")}-${take("month")}-${take("day")}`, time: `${take("hour")}:${take("minute")}` };
}

/** Resolve an IANA wall time. In a skipped DST hour, use the first viable later wall time. */
export function wallInstant(day: string, time: string, zone: string): string {
  const desired = Date.parse(`${day}T${time}:00Z`);
  const offsets = new Set<number>();
  for (const probe of [desired - 86400_000, desired, desired + 86400_000]) {
    const local = clockAt(probe, zone);
    offsets.add(Date.parse(`${local.day}T${local.time}:00Z`) - probe);
  }
  const candidates = [...offsets].map((offset) => desired - offset).sort((a, b) => a - b);
  const exactOrLater = candidates.find((value) => {
    const local = clockAt(value, zone);
    return `${local.day}T${local.time}` >= `${day}T${time}`;
  });
  return new Date(exactOrLater ?? candidates[0]!).toISOString();
}

export function shiftDay(now: number, settings: ShiftSettings) {
  const clock = clockAt(now, settings.zone);
  return clock.time < settings.start ? moveDay(clock.day, -1) : clock.day;
}

export function shiftDue(day: string, time: string, settings: ShiftSettings) {
  const overnight = settings.end < settings.start && time < settings.start;
  return wallInstant(overnight ? moveDay(day, 1) : day, time, settings.zone);
}

export function workingDay(day: string, settings: ShiftSettings) {
  return settings.days.includes(weekday(day)) && !settings.holidays.includes(day);
}

const defaults: Record<Scope, Array<[string, Category, string, Priority, Template["action"]?, string?]>> = {
  hr: [
    ["Update and verify attendance", "HR", "Enter attendance and double-check the recorded day.", "Critical", undefined, "attendance"],
    ["Review attendance exceptions", "HR", "Review lateness, early departures, absences and overbreaks. Follow up on findings in the center.", "High", undefined, "performance"],
    ["Send attendance and performance reports", "HR", "Generate and review the reports, then record the actual send and its recipient.", "High", "report", "reports"],
    ["Review employee documentation", "HR", "Check pending employee records and request missing documents.", "Normal", undefined, "directory"],
    ["Verify receipts and office expenses", "Administration", "Verify receipts against recorded office expenses.", "High", undefined, "expenses"],
    ["Review important emails and management instructions", "Administration", "Respond to important emails and follow up on outstanding instructions.", "High"],
    ["Review dashboard records and errors", "Dashboard Maintenance", "Review record quality and note required fixes or improvements.", "Normal", undefined, "overview"],
  ],
  driver: [
    ["Review driver document expiries and missing files", "Driver Compliance", "Review current expiry alerts and follow up on documentation.", "Critical", undefined, "/alerts"],
    ["Review DMV notices and enrollments", "Driver Compliance", "Check outstanding notices and enrollment status.", "High", undefined, "/s/dmv"],
    ["Review Clearinghouse queries", "Driver Compliance", "Check pending queries and follow up where needed.", "High", undefined, "/alerts"],
    ["Review drug-testing documents", "Driver Compliance", "Review drug-testing records and outstanding documentation.", "High", undefined, "/drug-tests"],
    ["Review temporary notes and driver issues", "Driver Compliance", "Review temporary notes and follow up on open issues.", "High", undefined, "/drivers"],
  ],
};

export function newAccount(scope: Scope, now: number): AccountData {
  const settings: ShiftSettings = { zone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", start: "18:00", end: "03:00", days: [1, 2, 3, 4, 5, 6], holidays: [] };
  const day = shiftDay(now, settings);
  const templates = defaults[scope].map(([name, category, description, priority, action, target], index): Template => ({
    id: `starter-${index}`, name, category, description, priority, kind: "Daily", date: day, time: "",
    days: [], since: day, ...(action ? { action } : {}), ...(target ? { target } : {}),
  }));
  return { enabledFrom: day, settings, templates: Object.fromEntries(templates.map((t) => [t.id, t])), work: {}, reviews: {}, snoozeUntil: 0 };
}

function scheduled(template: Template, day: string, settings: ShiftSettings) {
  if (template.archived || day < template.since || day < template.date) return false;
  if (template.kind === "One-time task" || template.kind === "Custom date") return template.date === day;
  if (!workingDay(day, settings)) return false;
  if (template.kind === "Weekly") return weekday(day) === weekday(template.date);
  if (template.kind === "Specific days") return template.days.includes(weekday(day));
  if (template.kind === "Monthly") {
    const [year, month] = day.split("-").map(Number);
    const last = new Date(Date.UTC(year!, month!, 0)).getUTCDate();
    const target = Math.min(last, Number(template.date.slice(8)));
    if (Number(day.slice(8)) < target) return false;
    for (let i = target; i < Number(day.slice(8)); i++) {
      if (workingDay(`${day.slice(0, 8)}${String(i).padStart(2, "0")}`, settings)) return false;
    }
  }
  return true;
}

export function materialize(
  data: AccountData, today: string, sources: Source[], now: number, activeSources: boolean,
  includeTask?: (item: WorkItem) => boolean,
): AccountData {
  let work = data.work;
  const write = (item: WorkItem) => {
    if (work === data.work) work = { ...work };
    work[item.id] = item;
  };
  const templates = Object.values(data.templates).filter((t) => !t.archived);
  for (let day = data.enabledFrom; day <= today; day = moveDay(day, 1)) {
    for (const t of templates) {
      const id = `schedule:${t.id}:${day}`;
      if (work[id] || !scheduled(t, day, data.settings)) continue;
      const { name, category, description, priority, action, target } = t;
      write({ id, name, category, description, priority, day, due: shiftDue(day, t.time || data.settings.end, data.settings),
        status: "Pending", notes: "", history: [], recurrence: t.kind, ...(action ? { action } : {}), ...(target ? { target } : {}) });
    }
  }
  if (activeSources) {
    const original = Object.values(work);
    const latest = new Map<string, WorkItem>();
    for (const item of original) if (item.sourceKey) latest.set(item.sourceKey, item);
    const active = new Set<string>();
    const at = new Date(now).toISOString();
    for (const source of sources) {
      if (active.has(source.key)) continue;
      active.add(source.key);
      const old = latest.get(source.key);
      if (old && !old.sourceCleared) {
        if (old.action !== "finding" || !settled(old) || old.description === source.description) {
          if (old.priority !== source.priority || old.description !== source.description) {
            write({ ...old, priority: source.priority, description: source.description });
          }
          continue;
        }
      }
      const { key, ...details } = source;
      const id = `source:${key}:${old ? at : "first"}`;
      write({ ...details, id, sourceKey: key, status: "Pending", notes: "", history: details.action === "finding" ? [{ at, event: "Finding identified", stage: "Finding identified", note: details.description }] : [] });
    }
    for (const [key, item] of latest) {
      if (active.has(key) || item.sourceCleared || includeTask?.(item) === false) continue;
      if (item.action === "finding") continue;
      write({ ...item, sourceCleared: true, history: [...item.history, { at, event: "Source issue cleared", note: "" }],
        ...(settled(item) ? {} : { status: "Completed" as const, completedAt: at }) });
    }
  }
  return work === data.work ? data : { ...data, work };
}

export const settled = (item: WorkItem) => item.status === "Completed" || item.status === "Not Applicable";
export const important = (item: WorkItem) => item.priority === "Critical" || item.priority === "High";
export const overdue = (item: WorkItem, now: number) => !settled(item) && Date.parse(item.due) <= now;
export const stillRequiresAction = (item: WorkItem) => !settled(item) || (!!item.sourceKey && !item.sourceCleared && item.status === "Not Applicable");

export function changeWork(item: WorkItem, patch: { status: Status; notes: string; stage?: Stage }, now: number): WorkItem {
  const notes = patch.notes.trim();
  if (patch.status === "Not Applicable" && !notes) throw Error("Enter a reason for marking this task Not Applicable.");
  if (patch.stage && !notes) throw Error("Enter a note describing the action or response.");
  if (item.action === "report" && patch.status === "Completed" && !notes) throw Error("Record when and to whom the report was sent.");
  if (item.action === "finding" && patch.status === "Completed" && patch.stage !== "Resolved") throw Error("Record the Resolved stage to complete this finding.");
  if (item.sourceKey && item.action !== "finding" && !item.sourceCleared && patch.status === "Completed") throw Error("Clear the issue in its source record before completing it.");
  const at = new Date(now).toISOString();
  const status = patch.stage === "Resolved" ? "Completed" :
    patch.stage && patch.status === "Pending" ? "In Progress" : patch.status;
  const next = { ...item, status, notes,
    history: [...item.history, { at, event: patch.stage ?? patch.status, note: notes, ...(patch.stage ? { stage: patch.stage } : {}) }] };
  if (next.status === "Completed") next.completedAt = item.completedAt ?? at;
  else delete next.completedAt;
  return next;
}

export function totals(items: WorkItem[], now: number): Totals {
  const completed = items.filter((i) => i.status === "Completed");
  return { assigned: items.length, completed: completed.length,
    missed: items.filter((i) => overdue(i, now) || (i.completedAt && i.completedAt > i.due) ||
      (i.status === "Not Applicable" && important(i))).length,
    overdue: items.filter((i) => overdue(i, now)).length,
    onTime: completed.length ? Math.round(completed.filter((i) => i.completedAt && i.completedAt <= i.due).length / completed.length * 100) : 0,
    awaiting: items.filter((i) => i.status === "Awaiting Response").length,
    followUps: items.filter((i) => stillRequiresAction(i) && (i.action === "finding" || i.sourceKey)).length };
}


export function finalizeShiftReview(
  data: AccountData, day: string, timestamp: number, notes: string, reasons: Record<string, string>,
  includeTask?: (item: WorkItem) => boolean,
): AccountData {
  if (shiftDay(timestamp, data.settings) !== day) {
    throw Error("The working shift changed. Review the new shift before finalizing.");
  }
  const rows = Object.values(data.work).filter((i) => includeTask?.(i) !== false &&
    (i.day === day || (i.day < day && stillRequiresAction(i))));
  const exceptions = rows.filter((i) => important(i) && stillRequiresAction(i)).map((item) => {
    const reason = reasons[item.id]?.trim();
    if (!reason) throw Error(`Enter a reason for: ${item.name}`);
    return { taskId: item.id, taskName: item.name, reason };
  });
  const review: Review = {
    day, at: new Date(timestamp).toISOString(), reason: notes.trim(),
    unfinished: exceptions.map((exception) => exception.taskId),
    exceptions, totals: totals(rows, timestamp),
  };
  return { ...data, reviews: { ...data.reviews, [day]: [...(data.reviews[day] ?? []), review] } };
}
