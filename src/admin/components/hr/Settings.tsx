import { useRef } from "react";
import { Download, Upload } from "lucide-react";
import { toast } from "sonner";
import { normalizeDept, useApp } from "@/admin/lib/store";
import { fmtTime, parseTime } from "@/admin/lib/calc";
import { normalizeTasks } from "@/admin/lib/normalize-tasks";
import { DEFAULT_MACHINE_TZ, MACHINE_TZ_OPTIONS, normalizeMachineTimeZone } from "@/admin/lib/punch-tz";
import { exportHrFinanceBlob, importHrFinanceBlob } from "@/admin/lib/hr-finance-sync";
import type { Dept } from "@/admin/lib/types";
import { SectionTitle, TimeInput, Toggle } from "./common";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

export function SettingsPanel() {
  const { depts: deptsRaw, upsertDept, removeDept, settings, setSettings } = useApp();
  const depts = (Array.isArray(deptsRaw) ? deptsRaw : [])
    .map((d) => normalizeDept(d as Partial<Dept> & Pick<Dept, "id">))
    .filter((d) => !!d.id);
  const num = (k: "grace" | "breakMin" | "breakLeeway" | "satTargetHours", label: string) => (
    <label><span className="lbl">{label}</span><input type="number" min={0} className="field" value={settings[k]} onChange={(e) => setSettings({ [k]: +e.target.value })} onInput={(e) => setSettings({ [k]: +(e.target as HTMLInputElement).value })} /></label>
  );
  return (
    <div className="space-y-8">
      <section>
        <SectionTitle title="Rules" sub="Punch pastes use the machine timezone below (ZKBioLink USA device by default). Values feed existing calc." />
        <div className="admin-emp-card grid gap-3 md:grid-cols-3">
          <label className="md:col-span-3"><span className="lbl">Company name (on PDFs)</span><input className="field" data-testid="admin-company-name" value={asText(settings.company)} onChange={(e) => setSettings({ company: e.target.value })} onInput={(e) => setSettings({ company: (e.target as HTMLInputElement).value })} /></label>
          <label className="md:col-span-3">
            <span className="lbl">Machine punch timezone</span>
            <select
              className="field"
              data-testid="admin-machine-timezone"
              value={normalizeMachineTimeZone(settings.machineTimeZone ?? DEFAULT_MACHINE_TZ)}
              onChange={(e) => setSettings({ machineTimeZone: e.target.value })}
            >
              {MACHINE_TZ_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <span className="admin-form-hint">ZKBioLink device is typically USA Pacific (America/Los_Angeles). Work location Asia/Karachi available for dated pastes. Clock-only pastes stay as wall minutes.</span>
          </label>
          {num("grace", "Late grace (min)")}
          {num("breakMin", "Break allowed (min)")}
          {num("breakLeeway", "Break leeway (min)")}
          {num("satTargetHours", "Saturday target (hours)")}
          <div className="flex items-end pb-2"><Toggle checked={settings.overpay} onChange={(v) => setSettings({ overpay: v })} label="Over pay (overtime & additional days) on" /></div>
          <div className="flex flex-col gap-1 md:col-span-3">
            <Toggle
              checked={!!settings.temporaryMonthEndEnabled}
              onChange={(v) => setSettings({ temporaryMonthEndEnabled: v })}
              label="Enable Temporary Month-End Attendance"
            />
            <span className="admin-form-hint">
              Off by default. When on, Attendance can mark selected employees Present — Provisional for salary prep
              before shift end (no invented hours). Manual HR Verified is never overwritten.
            </span>
          </div>
        </div>
      </section>
      <section>
        <SectionTitle
          title="Departments & shift times"
          right={<button type="button" className="btn-primary" onClick={() => upsertDept({ id: Math.random().toString(36).slice(2, 9), name: "New department", start: parseTime("9:00")!, end: parseTime("19:00")! })}>Add department</button>}
        />
        <div className="space-y-2">
          {depts.map((d) => (
            <div key={d.id} className="admin-emp-card grid gap-3 md:grid-cols-[1fr_160px_160px_auto] md:items-end">
              <label><span className="lbl">Name</span><input className="field" data-testid={`admin-dept-name-${d.id}`} value={asText(d.name)} onChange={(e) => upsertDept({ ...d, name: e.target.value })} onInput={(e) => upsertDept({ ...d, name: (e.target as HTMLInputElement).value })} /></label>
              <TimeInput label="Shift start" value={d.start} onChange={(v) => v != null && upsertDept({ ...d, start: v })} />
              <TimeInput label="Shift end" value={d.end} onChange={(v) => v != null && upsertDept({ ...d, end: v })} />
              <button type="button" className="btn-danger" onClick={() => confirm(`Delete ${asText(d.name)}?`) && removeDept(d.id)}>Delete</button>
              <p className="text-xs text-muted-foreground md:col-span-4">{fmtTime(d.start)} – {fmtTime(d.end)}</p>
            </div>
          ))}
        </div>
      </section>
      <BackupSection />
    </div>
  );
}

const BACKUP_KEYS = ["depts", "employees", "records", "perf", "tasks", "settings", "team", "logs"] as const;

/** Coerce Attendance backup payload shapes so restore never installs corrupt arrays/maps. */
export function healAttendanceBackupData(
  data: Record<string, unknown>,
  cur: {
    depts: unknown;
    employees: unknown;
    team: unknown;
    logs: unknown;
    records: unknown;
    perf: unknown;
    settings: unknown;
  },
) {
  const arr = <T,>(v: unknown, fallback: T[]): T[] => (Array.isArray(v) ? (v as T[]) : fallback);
  const obj = <T extends object>(v: unknown, fallback: T): T =>
    v && typeof v === "object" && !Array.isArray(v) ? (v as T) : fallback;
  return {
    depts: arr(data.depts, arr(cur.depts, [])),
    employees: arr(data.employees, arr(cur.employees, [])),
    team: arr(data.team, arr(cur.team, [])),
    logs: arr(data.logs, arr(cur.logs, [])),
    tasks: normalizeTasks(data.tasks),
    records: obj(data.records, obj(cur.records, {})),
    perf: obj(data.perf, obj(cur.perf, {})),
    settings: obj(data.settings, obj(cur.settings, {})),
  };
}

export function downloadBackup() {
  const s = useApp.getState();
  const attendance = Object.fromEntries(BACKUP_KEYS.map((k) => [k, s[k]]));
  const data = { ...attendance, hrFinance: exportHrFinanceBlob() };
  const blob = new Blob([JSON.stringify({ app: "hr-attendance", version: 1, exportedAt: new Date().toISOString(), data }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `attendance-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export async function restoreBackup(file: File) {
  try {
    const parsed = JSON.parse(await file.text()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      toast.error("That file is not an Attendance backup");
      return;
    }
    const envelope = parsed as { app?: unknown; data?: unknown };
    const data =
      envelope.app === "hr-attendance" && envelope.data && typeof envelope.data === "object" && !Array.isArray(envelope.data)
        ? (envelope.data as Record<string, unknown>)
        : null;
    if (!data || !Array.isArray(data.employees) || !Array.isArray(data.depts)) {
      toast.error("That file is not an Attendance backup");
      return;
    }
    if (!confirm("Restore this backup? It will REPLACE all current attendance data on this dashboard. Download a backup of the current data first if you need it.")) return;
    const cur = useApp.getState();
    useApp.setState(healAttendanceBackupData(data as Record<string, unknown>, cur) as never);
    if ("hrFinance" in data) importHrFinanceBlob(data.hrFinance);
    toast.success("Backup restored — saving to cloud");
  } catch {
    toast.error("Could not read this file");
  }
}

/** One-click Backup / Restore for the Admin shell — readable on card chrome (not sidebar tokens). */
export function BackupButtons() {
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex items-center gap-2" data-testid="admin-backup-toolbar">
      <button
        type="button"
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border-2 border-ink bg-card px-3 text-sm font-semibold text-foreground shadow-card hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        title="Download all attendance data as a file"
        data-testid="admin-backup-download"
        onClick={downloadBackup}
      >
        <Download className="size-4" /> Backup
      </button>
      <button
        type="button"
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border-2 border-ink bg-card px-3 text-sm font-semibold text-foreground shadow-card hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        title="Load a backup file into this dashboard"
        data-testid="admin-backup-restore"
        onClick={() => fileRef.current?.click()}
      >
        <Upload className="size-4" /> Restore
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void restoreBackup(f); }}
      />
    </div>
  );
}

function BackupSection() {
  return (
    <section>
      <SectionTitle title="Backup & restore" sub="Download all attendance data as a file, or load a backup file into this dashboard. The same buttons are also in the top bar." />
      <div className="panel flex flex-wrap items-center gap-3">
        <button className="btn-primary" onClick={downloadBackup}>Download backup</button>
        <label className="btn-danger cursor-pointer">
          Restore from backup
          <input type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void restoreBackup(f); }} />
        </label>
        <p className="w-full text-xs text-muted-foreground">Includes departments, employees, attendance, performance, tasks, settings, user accounts list and activity logs.</p>
      </div>
    </section>
  );
}
