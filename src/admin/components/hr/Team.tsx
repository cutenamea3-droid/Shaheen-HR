import { useMemo, useRef, useState } from "react";
import { normalizeDept, normalizeEmployee, useApp } from "@/admin/lib/store";
import { fmtTime, leaveBalance } from "@/admin/lib/calc";
import { normalizeAssignments } from "@/admin/lib/shift-assignment";
import { buildBankToAccountingReminder, useHrReminders } from "@/admin/lib/hr-reminders";
import type { Dept, Employee } from "@/admin/lib/types";
import { SectionTitle, Toggle, todayStr } from "./common";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

export function Team() {
  const {
    employees: employeesRaw,
    depts: deptsRaw,
    records: recordsRaw,
    addEmployee,
    updateEmployee,
    moveEmployee,
  } = useApp();
  const employees = useMemo(
    () =>
      (Array.isArray(employeesRaw) ? employeesRaw : [])
        .map((e) => normalizeEmployee(e as Partial<Employee> & Pick<Employee, "id">))
        .filter((e) => !!e.id),
    [employeesRaw],
  );
  const depts = useMemo(
    () =>
      (Array.isArray(deptsRaw) ? deptsRaw : [])
        .map((d) => normalizeDept(d as Partial<Dept> & Pick<Dept, "id">))
        .filter((d) => !!d.id),
    [deptsRaw],
  );
  const records =
    recordsRaw && typeof recordsRaw === "object" && !Array.isArray(recordsRaw) ? recordsRaw : {};
  const [name, setName] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);
  const [deptId, setDeptId] = useState(depts[0]?.id ?? "");
  const [after, setAfter] = useState(false);
  const [deptEffectiveFrom, setDeptEffectiveFrom] = useState(todayStr());
  const [createMsg, setCreateMsg] = useState("");
  const addSystemReminder = useHrReminders((s) => s.addSystem);

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Team"
        sub="Employee profiles — order here is the order in every report. Department changes keep historical shift effective dates for Late/Early. New hires create a bank-to-accounting mission."
      />
      <form
        className="admin-emp-card mb-1 grid gap-3 md:grid-cols-[1fr_1fr_auto_auto] md:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          const nextName = (asText(name).trim() || nameRef.current?.value || "").trim();
          if (!nextName) return;
          const norm = nextName.toLowerCase().replace(/\s+/g, " ");
          const dupActive = employees.some(
            (emp) =>
              !emp.inactive &&
              asText(emp.name).trim().toLowerCase().replace(/\s+/g, " ") === norm,
          );
          if (dupActive && !confirm(`An active employee named “${nextName}” already exists. Add anyway?`)) {
            setCreateMsg("Create cancelled — duplicate name.");
            return;
          }
          addEmployee({
            name: nextName,
            deptId,
            afterHours: after,
            joinMonth: todayStr().slice(0, 7),
            openingLeave: 0,
          });
          const created = useApp.getState().employees.at(-1);
          if (created?.id) {
            addSystemReminder(
              buildBankToAccountingReminder({
                employeeId: created.id,
                employeeName: created.name,
                due: todayStr(),
              }),
            );
            setCreateMsg(`Added ${created.name}. Bank mission created — complete Directory bank details.`);
          } else {
            setCreateMsg("");
          }
          setName("");
          setAfter(false);
        }}
      >
        {createMsg ? <p className="text-sm text-primary md:col-span-full">{createMsg}</p> : null}
        <label>
          <span className="lbl">Name</span>
          <input
            ref={nameRef}
            data-testid="admin-add-employee-name"
            className="field"
            value={asText(name)}
            onChange={(e) => setName(e.target.value)}
            onInput={(e) => setName((e.target as HTMLInputElement).value)}
          />
        </label>
        <label>
          <span className="lbl">Department</span>
          <select className="field" value={asText(deptId)} onChange={(e) => setDeptId(e.target.value)}>
            {depts.map((d) => (
              <option key={asText(d.id)} value={asText(d.id)}>
                {asText(d.name)} ({fmtTime(d.start)}–{fmtTime(d.end)})
              </option>
            ))}
          </select>
        </label>
        <Toggle checked={after} onChange={setAfter} label="After-hours (overnight)" />
        <button type="submit" className="btn-primary">
          Add employee
        </button>
      </form>

      <div className="admin-toolbar gap-2">
        <label className="flex items-center gap-2 text-sm">
          <span className="lbl mb-0">Dept change effective</span>
          <input
            type="date"
            className="field w-auto"
            value={asText(deptEffectiveFrom)}
            onChange={(e) => e.target.value && setDeptEffectiveFrom(e.target.value)}
            title="Applied when you change an employee's department below"
          />
        </label>
      </div>

      <div className="space-y-2">
        {employees.map((e, i) => {
          const dept = depts.find((d) => d.id === e.deptId);
          const hist = normalizeAssignments(e);
          const bal = leaveBalance(e, todayStr(), records);
          return (
            <div key={e.id} className="admin-emp-card space-y-3">
              <div className="grid gap-3 md:grid-cols-[80px_1fr_1fr_auto_120px_110px_auto] md:items-end">
                <label>
                  <span className="lbl">No.</span>
                  <input
                    type="number"
                    min={1}
                    max={employees.length}
                    className="field"
                    value={i + 1}
                    onChange={(ev) => moveEmployee(e.id, +ev.target.value - 1)}
                    onInput={(ev) => moveEmployee(e.id, +(ev.target as HTMLInputElement).value - 1)}
                  />
                </label>
                <label>
                  <span className="lbl">
                    Name
                    {e.inactive ? (
                      <span className="ml-2 rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-bold uppercase text-muted-foreground">
                        Inactive
                      </span>
                    ) : null}
                  </span>
                  <input
                    className="field"
                    data-testid={`admin-emp-name-${e.id}`}
                    value={asText(e.name)}
                    onChange={(ev) => updateEmployee(e.id, { name: ev.target.value })}
                    onInput={(ev) => updateEmployee(e.id, { name: (ev.target as HTMLInputElement).value })}
                  />
                </label>
                <label>
                  <span className="lbl">Department (shift)</span>
                  <select
                    className="field"
                    value={asText(e.deptId)}
                    onChange={(ev) =>
                      updateEmployee(e.id, {
                        deptId: ev.target.value,
                        deptEffectiveFrom,
                      })
                    }
                  >
                    {depts.map((d) => (
                      <option key={asText(d.id)} value={asText(d.id)}>
                        {asText(d.name)}
                      </option>
                    ))}
                  </select>
                </label>
                <Toggle
                  checked={e.afterHours}
                  onChange={(v) => updateEmployee(e.id, { afterHours: v })}
                  label="After-hours"
                />
                <label>
                  <span className="lbl">Leave from</span>
                  <input
                    type="month"
                    className="field"
                    value={asText(e.joinMonth)}
                    onChange={(ev) => ev.target.value && updateEmployee(e.id, { joinMonth: ev.target.value })}
                  />
                </label>
                <label>
                  <span className="lbl">Saved leaves</span>
                  <input
                    type="number"
                    min={0}
                    className="field"
                    value={Number.isFinite(e.openingLeave) ? e.openingLeave : ""}
                    onChange={(ev) => updateEmployee(e.id, { openingLeave: +ev.target.value })}
                    onInput={(ev) => updateEmployee(e.id, { openingLeave: +(ev.target as HTMLInputElement).value })}
                  />
                </label>
                <div className="admin-toolbar gap-1">
                  <button
                    type="button"
                    className="btn-ghost px-3"
                    disabled={i === 0}
                    onClick={() => moveEmployee(e.id, i - 1)}
                    aria-label="Move up"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn-ghost px-3"
                    disabled={i === employees.length - 1}
                    onClick={() => moveEmployee(e.id, i + 1)}
                    aria-label="Move down"
                  >
                    ↓
                  </button>
                  {e.inactive ? (
                    <button
                      type="button"
                      className="btn-primary px-3"
                      onClick={() => updateEmployee(e.id, { inactive: false })}
                      aria-label="Reactivate"
                      title="Restore soft-deleted employee (same ID)"
                    >
                      Restore
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn-danger px-3"
                      onClick={() => {
                        if (
                          confirm(
                            `Soft-delete ${asText(e.name)}?\n\nThey stay on the Team roster as inactive (same ID). Attendance history is kept. Use Restore to bring them back.\n\nThis does NOT wipe cloud records.`,
                          )
                        ) {
                          updateEmployee(e.id, { inactive: true });
                        }
                      }}
                      aria-label="Soft-delete"
                      title="Soft-delete (inactive) — keeps attendance history"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <label>
                  <span className="lbl">Email</span>
                  <input
                    type="email"
                    className="field"
                    data-testid={`admin-emp-email-${e.id}`}
                    value={asText(e.email)}
                    placeholder="optional — also on Directory side card"
                    onChange={(ev) => updateEmployee(e.id, { email: ev.target.value })}
                    onInput={(ev) => updateEmployee(e.id, { email: (ev.target as HTMLInputElement).value })}
                  />
                </label>
                <label>
                  <span className="lbl">Phone</span>
                  <input
                    type="tel"
                    className="field"
                    data-testid={`admin-emp-phone-${e.id}`}
                    value={asText(e.phone)}
                    placeholder="optional — also on Directory side card"
                    onChange={(ev) => updateEmployee(e.id, { phone: ev.target.value })}
                    onInput={(ev) => updateEmployee(e.id, { phone: (ev.target as HTMLInputElement).value })}
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                <span>
                  Current shift:{" "}
                  <strong className="text-foreground">
                    {dept
                      ? `${asText(dept.name)} ${fmtTime(dept.start)}–${fmtTime(dept.end)}`
                      : "Not configured"}
                  </strong>
                </span>
                <span>
                  Paid leave balance today: <strong className="text-foreground">{bal}</strong>
                </span>
                <span title="Preserved for Late/Early on past dates">
                  Shift history:{" "}
                  {hist
                    .map((a) => {
                      const d = depts.find((x) => x.id === a.deptId);
                      return `${a.effectiveFrom}→${d?.name ?? a.deptId}`;
                    })
                    .join(" · ")}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
