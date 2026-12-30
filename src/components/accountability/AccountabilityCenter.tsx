import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BellOff, ClipboardCheck, Clock3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  categories, changeWork, dayNames, finalizeShiftReview, important, materialize, moveDay, overdue, priorities, recurrences,
  shiftDay, stages, statuses, stillRequiresAction, totals, validDay, weekday,
  type AccountData, type Category, type Kind, type Priority, type Scope, type ShiftSettings, type Source,
  type Stage, type Status, type Template, type WorkItem,
} from "@/lib/accountability/model";
import type { AccountRepository } from "@/lib/accountability/repository";
import "./accountability.css";

export type AccountabilityLauncher = {
  panel: ReactNode;
  pending: number;
  urgent: number;
  quietUntil: number;
  shiftDate?: string;
  snooze: () => void;
};

type Props = {
  repository: AccountRepository;
  scope: Scope;
  ready: boolean;
  sourceReady?: boolean;
  includeTask?: (task: WorkItem) => boolean;
  pageTarget?: HTMLElement | null;
  openPage: () => void;
  unavailableReason?: string;
  sources: (data: AccountData, day: string) => Source[];
  reviewSource: (target: string, day: string) => void;
  children: (launcher: AccountabilityLauncher) => ReactNode;
};
const field = "min-h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-[15px]";
const urgentStyle = "border-red-700 bg-red-900 text-white";
const messageOf = (e: unknown) => typeof e === "object" && e != null && "message" in e ? String(e.message) : "Could not sync. Try again.";

function DateInput({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return <label className="space-y-1 text-[15px] font-semibold">{label}<input type="date" className={field} value={value} onChange={(e) => { if (validDay(e.target.value)) onChange(e.target.value); }} /></label>;
}

function Days({ selected, onChange }: { selected: number[]; onChange: (days: number[]) => void }) {
  return <div className="flex flex-wrap gap-2">{dayNames.map((day, index) => (
    <label key={day} className="flex items-center gap-2 rounded-lg border px-2.5 py-2 text-[15px]">
      <input type="checkbox" checked={selected.includes(index)} onChange={(e) => onChange(e.target.checked ? [...selected, index] : selected.filter((v) => v !== index))} />
      {day}
    </label>
  ))}</div>;
}

function ShiftForm({ value, save, disabled }: { value: ShiftSettings; save: (value: ShiftSettings) => Promise<boolean>; disabled: boolean }) {
  const [shift, setShift] = useState(value);
  const [holidays, setHolidays] = useState(value.holidays.join("\n"));
  const [error, setError] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    const dates = [...new Set(holidays.split(/[\s,]+/).filter(Boolean))].sort();
    if (dates.some((day) => !validDay(day)) || !shift.days.length || shift.start === shift.end) {
      setError("Choose working days, different start and end times, and valid YYYY-MM-DD holidays.");
      return;
    }
    let zone = shift.zone.trim();
    try { zone = new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone; }
    catch { setError("Enter a valid time zone such as Asia/Karachi or America/Los_Angeles."); return; }
    setError("");
    void save({ ...shift, zone, holidays: dates });
  }
  return <form className="space-y-3 rounded-xl border p-4" onSubmit={submit}>
    <h3 className="text-[20px] font-bold">Working shift</h3>
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="text-[15px] font-semibold">Time zone<input required className={field} value={shift.zone} onChange={(e) => setShift({ ...shift, zone: e.target.value })} /></label>
      <label className="text-[15px] font-semibold">Shift start<input required type="time" className={field} value={shift.start} onChange={(e) => setShift({ ...shift, start: e.target.value })} /></label>
      <label className="text-[15px] font-semibold">Shift end<input required type="time" className={field} value={shift.end} onChange={(e) => setShift({ ...shift, end: e.target.value })} /></label>
    </div>
    <Days selected={shift.days} onChange={(days) => setShift({ ...shift, days })} />
    <label className="block text-[15px] font-semibold">Holidays, one YYYY-MM-DD date per line<textarea className={field} rows={3} value={holidays} onChange={(e) => setHolidays(e.target.value)} /></label>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    <Button disabled={disabled}>Save shift</Button>
  </form>;
}

function TemplateForm({ initial, scope, save, cancel, disabled }: {
  initial: Template; scope: Scope; save: (template: Template) => Promise<boolean>; cancel: () => void; disabled: boolean;
}) {
  const [task, setTask] = useState(initial);
  const [error, setError] = useState("");
  const choices = scope === "driver" ? categories.filter((c) => c !== "HR") : categories.filter((c) => c !== "Driver Compliance");
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!task.name.trim() || (task.kind === "Specific days" && !task.days.length)) {
      setError("Enter a name and select at least one day for a specific-days schedule.");
      return;
    }
    void save({ ...task, name: task.name.trim(), description: task.description.trim() });
  }
  return <form className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2" onSubmit={submit}>
    <label className="text-[15px] font-semibold">Task name<input required maxLength={160} className={field} value={task.name} onChange={(e) => setTask({ ...task, name: e.target.value })} /></label>
    <label className="text-[15px] font-semibold">Category<select className={field} value={task.category} onChange={(e) => setTask({ ...task, category: e.target.value as Category })}>{choices.map((c) => <option key={c}>{c}</option>)}</select></label>
    <label className="text-[15px] font-semibold sm:col-span-2">Description<textarea rows={2} maxLength={2000} className={field} value={task.description} onChange={(e) => setTask({ ...task, description: e.target.value })} /></label>
    <label className="text-[15px] font-semibold">Priority<select className={field} value={task.priority} onChange={(e) => setTask({ ...task, priority: e.target.value as Priority })}>{priorities.map((p) => <option key={p}>{p}</option>)}</select></label>
    <label className="text-[15px] font-semibold">Recurrence<select className={field} value={task.kind} onChange={(e) => setTask({ ...task, kind: e.target.value as Kind })}>{recurrences.map((r) => <option key={r}>{r}</option>)}</select></label>
    <DateInput value={task.date} onChange={(date) => setTask({ ...task, date })} label="Start or due date" />
    <label className="text-[15px] font-semibold">Deadline time (blank uses shift end)<input className={field} type="time" value={task.time} onChange={(e) => setTask({ ...task, time: e.target.value })} /></label>
    {task.kind === "Specific days" && <div className="sm:col-span-2"><Days selected={task.days} onChange={(days) => setTask({ ...task, days })} /></div>}
    {error && <p role="alert" className="text-destructive sm:col-span-2">{error}</p>}
    <div className="flex gap-2 sm:col-span-2"><Button disabled={disabled}>Save task</Button><Button variant="outline" type="button" onClick={cancel}>Cancel</Button></div>
  </form>;
}

function TaskEditor({ item, save, busy, actions }: {
  item: WorkItem;
  save: (status: Status, notes: string, stage?: Stage) => Promise<boolean>;
  busy: boolean;
  actions: ReactNode;
}) {
  const [status, setStatus] = useState(item.status);
  const [note, setNote] = useState("");
  const [stage, setStage] = useState<Stage | "">("");
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    try { changeWork(item, { status, notes: note, ...(stage ? { stage } : {}) }, Date.now()); }
    catch (error) { setError(messageOf(error)); return; }
    setError("");
    if (await save(status, note, stage || undefined)) { setNote(""); setStage(""); setExpanded(false); }
  }
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      {actions}
      <Button type="button" variant="outline" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>{item.action === "finding" ? "Record employee action" : item.action === "report" ? "Record report status" : "Update task"}</Button>
    </div>
    {expanded && <form className="space-y-3 rounded-lg border bg-background p-3" onSubmit={(e) => void submit(e)}>
      <div className="flex flex-wrap gap-2">
        <label className="text-[15px] font-semibold">Status<select className={field} value={status} onChange={(e) => setStatus(e.target.value as Status)}>{statuses.map((s) => <option key={s}>{s}</option>)}</select></label>
        {item.action === "finding" && <label className="text-[15px] font-semibold">Action stage<select className={field} value={stage} onChange={(e) => setStage(e.target.value as Stage | "")}><option value="">Choose stage</option>{stages.map((s) => <option key={s}>{s}</option>)}</select></label>}
      </div>
      <label className="block text-[15px] font-semibold">{item.action === "report" ? "Send details or status notes" : "Notes or reason"}<textarea className={field} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} rows={2} /></label>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <Button size="sm" disabled={busy}>Save update</Button>
    </form>}
  </div>;
}

export function AccountabilityCenter({ repository, scope, ready, sourceReady = true, includeTask, sources, reviewSource, children, pageTarget, openPage, unavailableReason }: Props) {
  const [state, setState] = useState<AccountData | null>(null);
  const [user, setUser] = useState("");
  const [view, setView] = useState<"Today" | "End of shift" | "History" | "Schedules">("Today");
  const [when, setWhen] = useState("");
  const [period, setPeriod] = useState<"Daily" | "Weekly" | "Monthly">("Daily");
  const [reason, setReason] = useState("");
  const [exceptions, setExceptions] = useState<{ day: string; reasons: Record<string, string> }>({ day: "", reasons: {} });
  const [simple, setSimple] = useState(true);
  const [edit, setEdit] = useState<Template | null>(null);
  const [now, setNow] = useState(Date.now);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const today = state ? shiftDay(now, state.settings) : "";

  useEffect(() => {
    const refresh = () => setNow(Date.now());
    window.addEventListener("focus", refresh);
    const timer = window.setInterval(refresh, 30_000);
    return () => { window.removeEventListener("focus", refresh); window.clearInterval(timer); };
  }, []);
  useEffect(() => {
    let cancelled = false;
    if (!ready) return;
    setLoading(true);
    void repository.currentUser().then(async (id) => ({ id, row: await repository.load(id) }))
      .then(({ id, row }) => { if (!cancelled) { setUser(id); setState(row.state); setError(""); } })
      .catch((e) => { if (!cancelled) setError(messageOf(e)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [repository, ready]);

  async function save(apply: (old: AccountData) => AccountData, syncing = false) {
    if (!user || locked.current || !ready) return false;
    locked.current = true;
    if (!syncing) setBusy(true);
    try {
      setState(await repository.update(user, apply));
      setError("");
      return true;
    } catch (error) {
      setError(messageOf(error));
      return false;
    } finally {
      locked.current = false;
      if (!syncing) setBusy(false);
    }
  }

  const linkedSources = useMemo(() => state && today && sourceReady ? sources(state, today) : [], [state, today, sourceReady, sources]);

  useEffect(() => {
    if (!state || !user || !ready || locked.current) return;
    const day = shiftDay(now, state.settings);
    const candidate = materialize(state, day, linkedSources, now, sourceReady, includeTask);
    if (candidate !== state) {
      void save((latest) => {
        const latestDay = shiftDay(now, latest.settings);
        return materialize(latest, latestDay, sourceReady ? sources(latest, latestDay) : [], now, sourceReady, includeTask);
      }, true);
    }
    // Reconcile when input records change or the shift clock advances.
  }, [state, sources, linkedSources, now, user, ready, sourceReady, includeTask]);

  const items = state ? Object.values(state.work).filter((item) => includeTask?.(item) !== false) : [];
  const assigned = items.filter((i) => i.day === today);
  const carried = items.filter((i) => i.day < today && stillRequiresAction(i));
  const urgent = items.filter((i) => i.day <= today && stillRequiresAction(i) && (i.priority === "Critical" || overdue(i, now)));
  const pending = [...assigned, ...carried].filter(stillRequiresAction);
  const sorted = (list: WorkItem[]) => [...list].sort((a, b) =>
    Number(stillRequiresAction(b)) - Number(stillRequiresAction(a)) ||
    Number(overdue(b, now)) - Number(overdue(a, now)) ||
    priorities.indexOf(a.priority) - priorities.indexOf(b.priority) || a.due.localeCompare(b.due));
  const reviewItems = [...assigned, ...carried];
  const simpleItems = reviewItems.filter((item) => stillRequiresAction(item) &&
    (item.day === today || item.priority === "Critical" || overdue(item, now)));
  const displayItems = simple ? simpleItems : reviewItems;
  const unresolved = reviewItems.filter((i) => important(i) && stillRequiresAction(i));
  const day = when || today;
  const weeklyStart = day ? moveDay(day, -(weekday(day) + 6) % 7) : "";
  const reportItems = items.filter((i) => period === "Daily" ? i.day === day
    : period === "Weekly" ? i.day >= weeklyStart && i.day <= moveDay(weeklyStart, 6)
      : i.day.startsWith(day.slice(0, 7)));
  const report = totals(reportItems, now);
  const reasons = exceptions.day === today ? exceptions.reasons : {};
  const currentReview = state?.reviews[today]?.at(-1);
  const historicalReview = state?.reviews[day]?.at(-1);
  const historicalExceptions = historicalReview?.exceptions?.filter(({ taskId }) => {
    const item = state?.work[taskId];
    return !includeTask || (!!item && includeTask(item));
  }) ?? [];
  const snooze = () => { void save((old) => ({ ...old, snoozeUntil: Date.now() + 3600000 })); };
  const deadline = (item: WorkItem) => new Date(item.due).toLocaleString(undefined, { timeZone: state?.settings.zone, dateStyle: "medium", timeStyle: "short" });
  function taskList(list: WorkItem[]) {
    if (!list.length) return <p className="rounded-xl border p-4 text-muted-foreground">No tasks in this view.</p>;
    return <ul className="accountability-task-grid">{sorted(list).map((item) => {
      const late = overdue(item, now);
      const tone = item.status === "Completed" ? "completed"
        : late ? "overdue" : item.priority === "Critical" ? "critical" : "pending";
      return (
        <li key={item.id} data-tone={tone} className="accountability-card min-w-0 space-y-3 rounded-xl border border-border p-[16px] sm:p-[20px]">
          <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
            <h3 className="min-w-0 flex-[1_1_240px] text-[19px] leading-snug font-extrabold">{item.name}</h3>
            <span className="accountability-badge rounded-full px-3 py-1 font-bold">{late ? "Overdue" : item.status} · {item.priority}</span>
          </div>
          <p className="accountability-meta">
            {item.category}{item.recurrence ? ` · ${item.recurrence}` : ""} · <strong>Due {deadline(item)}</strong>
            {item.day < today && stillRequiresAction(item) ? " · Carried forward" : ""}
            {item.completedAt ? ` · Completed ${new Date(item.completedAt).toLocaleString()}` : ""}
          </p>
          {item.description && <p>{item.description}</p>}
          <TaskEditor key={`${item.id}:${item.history.length}`} item={item} save={(status, notes, stage) => update(item.id, status, notes, stage)} busy={busy}
            actions={<>
              {item.target && <Button type="button" variant="outline" onClick={() => reviewSource(item.target!, item.day)}>Open record</Button>}
              {item.status === "Pending" && !item.action && !item.sourceKey && <Button type="button" disabled={busy} onClick={() => void update(item.id, "Completed", "")}>Complete</Button>}
            </>} />
          {item.history.length > 0 && <details className="accountability-meta"><summary className="cursor-pointer font-semibold">History ({item.history.length})</summary><ol className="space-y-1 pt-2">{item.history.map((h, index) => <li key={index}>{new Date(h.at).toLocaleString()} · {h.event}{h.note ? ` · ${h.note}` : ""}</li>)}</ol></details>}
        </li>
      );
    })}</ul>;
  }

  function update(id: string, status: Status, notes: string, stage?: Stage) {
    return save((old) => {
      const item = old.work[id];
      if (!item) throw new Error("This task is unavailable.");
      return { ...old, work: { ...old.work, [id]: changeWork(item, { status, notes, ...(stage ? { stage } : {}) }, Date.now()) } };
    });
  }

  async function finalize() {
    if (await save((old) => finalizeShiftReview(old, today, Date.now(), reason, reasons, includeTask))) {
      setReason("");
      setExceptions({ day: "", reasons: {} });
    }
  }

  const launcher: AccountabilityLauncher = {
    pending: pending.length, urgent: urgent.length, quietUntil: state?.snoozeUntil ?? 0, ...(today ? { shiftDate: today } : {}), snooze,
    panel: <section className="mb-3 space-y-2 rounded-xl border border-primary/40 bg-card p-3" aria-label="Accountability quick actions">
      <div className="flex flex-wrap items-center justify-between gap-2"><strong>My responsibilities</strong>
        <Button size="sm" onClick={() => { setView("Today"); openPage(); }}><ClipboardCheck className="size-4" />Open center</Button>
      </div>
      {state && <p className="text-[15px] font-bold">{pending.length} pending · {urgent.length} urgent · {pending.filter((i) => i.action === "finding").length} employee actions</p>}
      {sorted(pending).slice(0, 3).map((i) => <div key={i.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-[15px]">
        <span>{i.name}</span>{i.target && <Button size="sm" variant="outline" onClick={() => reviewSource(i.target!, i.day)}>Open record</Button>}
      </div>)}
    </section>,
  };
  const scopeLabel = scope === "hr" ? "HR, Administration and Dashboard Maintenance" : "Driver Compliance";
  const content = <>
        {!ready && <p className="rounded-xl border border-border bg-card p-4 text-[15px]" role="status">{unavailableReason ?? "Reconnect to your dashboard account to load private responsibilities."}</p>}
        {loading && <p role="status">Loading your accountability records…</p>}
        {error && <p role="alert" className="rounded-lg border border-destructive/50 p-2 text-[15px] text-destructive">{!state ? "The private accountability storage is unavailable. " : ""}{error}</p>}
        {ready && state && <>
          <nav aria-label="Accountability views" className="flex flex-wrap gap-2 rounded-xl border bg-card p-2">
            {(["Today", "End of shift", "History", "Schedules"] as const).map((v) => <Button key={v} type="button" variant={view === v ? "default" : "outline"} aria-pressed={view === v} onClick={() => setView(v)}>{v}</Button>)}
            <Button type="button" variant="outline" disabled={busy || state.snoozeUntil > now} onClick={snooze}><BellOff className="size-4" />{state.snoozeUntil > now ? "Reminders snoozed" : "Snooze 1 hour"}</Button>
          </nav>
          {view === "Today" && <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[20px] font-extrabold">Shift responsibilities</h2>
              <Button variant="outline" aria-pressed={simple} onClick={() => setSimple(!simple)}>{simple ? "Show all tasks" : "Simple mode"}</Button>
            </div>
            {!displayItems.length && taskList([])}
            {categories.map((category) => {
              const group = displayItems.filter((item) => item.category === category);
              return group.length > 0 && <section key={category} className="space-y-2">
                <h3 className="border-b pb-2 text-[17px] font-extrabold">{category} <span className="ml-1 font-semibold text-muted-foreground">{group.length}</span></h3>
                {taskList(group)}
              </section>;
            })}
          </>}
          {view === "End of shift" && <>
            <p className="font-semibold">{reviewItems.filter((i) => i.status === "Completed").length} completed · {pending.length} pending · {pending.filter((i) => overdue(i, now)).length} overdue · {reviewItems.filter((i) => i.action === "report" && i.status === "Completed").length} reports sent</p>
            <p className="text-[15px]">{reviewItems.flatMap((i) => i.history).filter((h) => h.stage === "Action taken").length} employee actions recorded · {reviewItems.filter((i) => i.category === "Driver Compliance" && stillRequiresAction(i)).length} driver follow-ups · {pending.filter((i) => i.status === "Awaiting Response").length} awaiting response</p>
            {unresolved.length > 0 && <fieldset className="space-y-3 rounded-xl border-2 border-red-800 bg-card p-4">
              <legend className={`rounded-full px-3 py-1 text-[15px] font-bold ${urgentStyle}`}>Reasons required</legend>
              <p className="text-[15px] text-muted-foreground">Explain why each critical or high-priority task is still open. These tasks carry forward with their original deadlines.</p>
              {unresolved.map((item) => <label key={item.id} className="block space-y-1 text-[15px] font-bold">
                <span>{item.name}</span>
                <textarea required rows={2} maxLength={1000} className={field} value={reasons[item.id] ?? ""}
                  onChange={(e) => { const value = e.target.value; setExceptions({ day: today, reasons: { ...reasons, [item.id]: value } }); }} />
              </label>)}
            </fieldset>}
            <label className="block text-[15px] font-semibold">Shift notes (optional)<textarea className={field} value={reason} maxLength={4000} onChange={(e) => setReason(e.target.value)} rows={3} /></label>
            <div><Button disabled={busy || unresolved.some((item) => !reasons[item.id]?.trim())} onClick={() => void finalize()}>Finalize review</Button></div>
            {currentReview && <p role="status">Review saved {new Date(currentReview.at).toLocaleString()}</p>}
            {taskList(reviewItems)}
          </>}
          {view === "History" && <>
            <div className="flex flex-wrap gap-3"><DateInput value={day} onChange={setWhen} label="Review date" /><label className="text-[15px] font-semibold">Report period<select className={field} value={period} onChange={(e) => setPeriod(e.target.value as typeof period)}><option>Daily</option><option>Weekly</option><option>Monthly</option></select></label></div>
            <p className="font-bold">{report.assigned} assigned · {report.completed} completed · {report.missed} missed · {report.overdue} overdue · {report.onTime}% on time · {report.followUps} pending follow-ups</p>
            <ul className="grid gap-2 sm:grid-cols-2">{categories.map((category) => {
              const t = totals(reportItems.filter((i) => i.category === category), now);
              return t.assigned ? <li className="rounded-lg border p-2 text-[15px]" key={category}><strong>{category}</strong> · {t.completed}/{t.assigned} complete · {t.missed} missed · {t.onTime}% on time</li> : null;
            })}</ul>
            {historicalReview && <section className="space-y-2 rounded-lg border p-3 text-[15px]">
              <h3 className="font-bold">End-of-shift review</h3>
              <p>{historicalReview.totals.completed} completed when finalized. {historicalReview.reason}</p>
              {historicalExceptions.length > 0 && <ul className="list-inside list-disc">
                {historicalExceptions.map((item) => <li key={item.taskId}><strong>{item.taskName}</strong> · {item.reason}</li>)}
              </ul>}
            </section>}
            {taskList(reportItems)}
          </>}
          {view === "Schedules" && <>
            <ShiftForm value={state.settings} save={(settings) => save((old) => ({ ...old, settings }))} disabled={busy} />
            <div className="flex items-center justify-between gap-2"><h3 className="text-[20px] font-bold">Task schedules</h3><Button onClick={() => setEdit({ id: crypto.randomUUID(), name: "", category: scope === "hr" ? "HR" : "Driver Compliance", description: "", priority: "Normal", date: today, since: today, time: "", days: [], kind: "One-time task" })}>Add task</Button></div>
            {edit && <TemplateForm key={edit.id} initial={edit} scope={scope} cancel={() => setEdit(null)} save={async (template) => {
              const ok = await save((old) => ({ ...old, templates: { ...old.templates, [template.id]: { ...template, since: today } } }));
              if (ok) setEdit(null);
              return ok;
            }} disabled={busy} />}
            <ul className="space-y-2">{Object.values(state.templates).filter((t) => !t.archived).map((t) => <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2" key={t.id}>
              <span><strong>{t.name}</strong> · {t.kind}</span>
              <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setEdit(t)}>Edit</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void save((old) => ({ ...old, templates: { ...old.templates, [t.id]: { ...old.templates[t.id]!, archived: true } } }))}>Remove schedule</Button></div>
            </li>)}</ul>
          </>}
        </>}
    </>;
  const shiftDate = today ? new Date(`${today}T12:00:00Z`).toLocaleDateString(undefined, {
    dateStyle: "full", timeZone: "UTC",
  }) : "";
  const metrics = [
    { label: "Pending", number: pending.length, tone: "pending" },
    { label: "Overdue", number: pending.filter((i) => overdue(i, now)).length, tone: "overdue" },
    { label: "Critical", number: pending.filter((i) => i.priority === "Critical").length, tone: "critical" },
    { label: "Completed", number: assigned.filter((i) => i.status === "Completed").length, tone: "completed" },
  ];
  return <>
    {children(launcher)}
    {pageTarget ? createPortal(
      <section className="accountability-page space-y-5 pb-12" aria-labelledby="accountability-page-title">
        <header className="accountability-hero space-y-5 rounded-2xl border border-border p-[18px] sm:p-[24px]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[15px] font-semibold text-muted-foreground">{scopeLabel}</p>
              <h1 id="accountability-page-title" className="accountability-title mt-1 font-extrabold tracking-tight">Daily Accountability</h1>
            </div>
            {ready && state && <div className="accountability-shift flex items-start gap-3 rounded-xl border px-4 py-3">
              <Clock3 className="mt-1 size-[20px] shrink-0 text-primary" aria-hidden />
              <div><p className="font-bold">{shiftDate}</p><p className="accountability-meta">{state.settings.start}–{state.settings.end} · {state.settings.zone}</p></div>
            </div>}
          </div>
          {ready && state && <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {metrics.map(({ label, number, tone }) => <div key={label} data-tone={tone} className="accountability-metric min-w-0 rounded-xl border px-4 py-3">
              <dt className="font-bold">{label}</dt>
              <dd className="mt-1 font-extrabold">{number}</dd>
            </div>)}
          </dl>}
        </header>
        {content}
      </section>, pageTarget,
    ) : null}
  </>;
}
