import { useEffect, useMemo, useState } from "react";
import { normalizeDept, normalizeEmployee, useApp } from "@/admin/lib/store";
import { calcDay, fmtHours, monthDays, prettyDate } from "@/admin/lib/calc";
import {
  OT_APPROVAL_CATEGORY_LABEL,
  collectHolidayLedgerRows,
  collectOtCandidates,
  otApprovalId,
  useOtApprovalStore,
  type OtApprovalCategory,
  type OtApprovalKind,
  type OtApprovalStatus,
} from "@/admin/lib/ot-approval";
import { useCompanyOffStore } from "@/admin/lib/company-off-store";
import type { Dept, Employee } from "@/admin/lib/types";
import { SectionTitle, todayStr } from "./common";

type Row = {
  d: string;
  kind: OtApprovalKind | "holiday_ledger";
  category: OtApprovalCategory;
  min: number;
  note: string;
  status: OtApprovalStatus;
  id: string;
  payable: boolean;
  source: string;
};

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

export function Overtime() {
  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const [dept, setDept] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | OtApprovalStatus>("all");
  const [categoryFilter, setCategoryFilter] = useState<"all" | OtApprovalCategory>("all");
  const {
    employees: employeesRaw,
    depts: deptsRaw,
    records: recordsRaw,
    settings,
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
  const rowsMapRaw = useOtApprovalStore((s) => s.rows);
  const rowsMap =
    rowsMapRaw && typeof rowsMapRaw === "object" && !Array.isArray(rowsMapRaw) ? rowsMapRaw : {};
  const ensureCandidate = useOtApprovalStore((s) => s.ensureCandidate);
  const setStatus = useOtApprovalStore((s) => s.setStatus);
  const credits = useCompanyOffStore((s) => s.credits);
  const extraPays = useCompanyOffStore((s) => s.extraPays);

  const candidates = useMemo(() => {
    const input: Parameters<typeof collectOtCandidates>[0] = {
      employees,
      depts,
      records,
      settings,
      month,
      credits,
    };
    if (dept) input.deptId = dept;
    return collectOtCandidates(input);
  }, [employees, depts, records, settings, month, dept, credits]);

  useEffect(() => {
    for (const c of candidates) ensureCandidate(c);
  }, [candidates, ensureCandidate]);

  const holidayLedger = useMemo(
    () => collectHolidayLedgerRows({ credits, extraPays, month }),
    [credits, extraPays, month],
  );

  const list = employees
    .map((e, i) => {
      const rows: Row[] = [];
      const seen = new Set<string>();
      monthDays(month).forEach((d) => {
        const r = records[d]?.[e.id];
        if (!r) return;
        const c = calcDay(e, depts.find((x) => x.id === e.deptId), d, r, settings);
        if (c.overtimeMin > 0 || (!r.holidayAdditionalDay && r.otMarked && r.otMode === "custom" && Number(r.otHours) > 0)) {
          const id = otApprovalId(e.id, d, "overtime");
          const ap = rowsMap[id];
          const min =
            c.overtimeMin > 0 ? c.overtimeMin : Math.round(Number(r.otHours) * 60);
          rows.push({
            d,
            kind: "overtime",
            category: ap?.category ?? "overtime",
            min: ap?.minutes ?? min,
            note: ap?.note || (r.note == null ? "" : typeof r.note === "string" ? r.note : String(r.note)),
            status: ap?.status ?? "pending",
            id,
            payable: ap?.payable !== false,
            source: ap?.source ?? (r.otMode === "custom" ? "manual" : "auto"),
          });
          seen.add(id);
        }
        if (c.extraDay) {
          const id = otApprovalId(e.id, d, "additional_day");
          const ap = rowsMap[id];
          rows.push({
            d,
            kind: "additional_day",
            category: ap?.category ?? "ordinary_additional_day",
            min: ap?.minutes ?? c.extraDayMin,
            note:
              ap?.note ||
              (r.note == null ? "" : typeof r.note === "string" ? r.note : String(r.note)),
            status: ap?.status ?? "pending",
            id,
            payable: ap?.payable !== false,
            source: ap?.source ?? "auto",
          });
          seen.add(id);
        }
      });
      // Include stored approval rows that attendance no longer surfaces (recovery).
      for (const ap of Object.values(rowsMap)) {
        if (ap.employeeId !== e.id) continue;
        if (!asText(ap.date).startsWith(month)) continue;
        if (seen.has(ap.id)) continue;
        if (ap.kind === "overtime" && records[ap.date]?.[e.id]?.holidayAdditionalDay) continue;
        rows.push({
          d: ap.date,
          kind: ap.kind,
          category: ap.category ?? (ap.kind === "additional_day" ? "ordinary_additional_day" : "overtime"),
          min: ap.minutes,
          note: ap.note,
          status: ap.status,
          id: ap.id,
          payable: ap.payable !== false,
          source: ap.source ?? "auto",
        });
      }
      // Holiday ledger categories for this employee
      for (const h of holidayLedger) {
        if (h.employeeId !== e.id) continue;
        rows.push({
          d: h.date,
          kind: "holiday_ledger",
          category: h.category,
          min: h.minutes,
          note: h.note,
          status: h.status,
          id: h.id,
          payable: h.payable,
          source: "manual",
        });
      }
      const filtered = rows.filter((x) => {
        if (statusFilter !== "all" && x.status !== statusFilter) return false;
        if (categoryFilter !== "all" && x.category !== categoryFilter) return false;
        return true;
      });
      const ot = rows.filter((x) => x.kind === "overtime").reduce((a, x) => a + x.min, 0);
      const ex = rows.filter((x) => x.kind === "additional_day" && x.payable);
      const approvedOt = rows
        .filter((x) => x.kind === "overtime" && x.status === "approved" && x.payable)
        .reduce((a, x) => a + x.min, 0);
      const approvedEx = rows.filter(
        (x) => x.kind === "additional_day" && x.status === "approved" && x.payable,
      );
      return {
        e,
        n: i + 1,
        rows: filtered,
        allRows: rows,
        ot,
        exDays: ex.length,
        exMin: ex.reduce((a, x) => a + x.min, 0),
        approvedOt,
        approvedExDays: approvedEx.length,
        approvedExMin: approvedEx.reduce((a, x) => a + x.min, 0),
      };
    })
    .filter((x) => (!dept || x.e.deptId === dept) && x.allRows.length);

  const tot = list.reduce(
    (a, x) => ({
      ot: a.ot + x.ot,
      d: a.d + x.exDays,
      m: a.m + x.exMin,
      aOt: a.aOt + x.approvedOt,
      aD: a.aD + x.approvedExDays,
    }),
    { ot: 0, d: 0, m: 0, aOt: 0, aD: 0 },
  );

  return (
    <div>
      <SectionTitle
        title="Overtime & Additional Days Approval"
        sub={
          settings.overpay
            ? "Mark in Attendance → approve here for pay. Additional Day only when HR checks it (never auto Sunday). Custom OT persists without Punch Out."
            : "Over pay is turned off in Settings — marking/approval UI still lists attendance marks"
        }
        right={
          <div className="flex flex-wrap gap-2">
            <select className="field w-auto" value={asText(dept)} onChange={(e) => setDept(e.target.value)} aria-label="Department">
              <option value="">All departments</option>
              {depts.map((d) => (
                <option key={asText(d.id)} value={asText(d.id)}>
                  {asText(d.name)}
                </option>
              ))}
            </select>
            <input
              type="month"
              className="field w-auto"
              value={asText(month)}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
              aria-label="Month"
            />
          </div>
        }
      />

      <div className="mb-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm" role="note">
        <strong>Bonus ≠ OT ≠ Additional Days ≠ Holiday credit.</strong> Sunday/holiday work is a normal day
        unless HR checks Additional Day (or converts holiday credit). Custom OT saves independently of Punch Out.
        Used Comp Off is non-payable. Holiday convert = basic÷divisor (not Rs 2000). Approvals sync under{" "}
        <code>app_state.hrFinance</code>.
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {(
          [
            ["Employees", list.length],
            ["OT hours", fmtHours(tot.ot)],
            ["Additional days", tot.d],
            ["Approved OT h", fmtHours(tot.aOt)],
            ["Approved addl days", tot.aD],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="admin-stat">
            <p className="admin-stat-label">{k}</p>
            <p className="admin-stat-value">{v}</p>
          </div>
        ))}
      </div>

      <div className="admin-toolbar mb-3 flex-wrap gap-2">
        {(["all", "pending", "approved", "rejected"] as const).map((f) => (
          <button
            key={f}
            type="button"
            className={statusFilter === f ? "btn-primary" : "btn-ghost"}
            onClick={() => setStatusFilter(f)}
          >
            {f === "all" ? "All" : f[0]!.toUpperCase() + f.slice(1)}
          </button>
        ))}
      </div>

      <div className="admin-toolbar mb-3 flex-wrap gap-2">
        {(
          [
            "all",
            "overtime",
            "ordinary_additional_day",
            "holiday_available",
            "used_comp_off",
            "converted_extra_paid",
          ] as const
        ).map((f) => (
          <button
            key={f}
            type="button"
            className={categoryFilter === f ? "btn-primary" : "btn-ghost"}
            onClick={() => setCategoryFilter(f)}
          >
            {f === "all" ? "All categories" : OT_APPROVAL_CATEGORY_LABEL[f]}
          </button>
        ))}
      </div>

      {list.length === 0 && (
        <div className="panel text-sm text-muted-foreground">No overtime or additional days this month.</div>
      )}
      <div className="space-y-3">
        {list.map((x) => (
          <div key={x.e.id} className="admin-emp-card">
            <div className="admin-emp-head">
              <h3 className="font-bold tracking-tight">
                {x.n}. {asText(x.e.name)}{" "}
                <span className="text-sm font-normal text-muted-foreground">
                  · {asText(depts.find((d) => d.id === x.e.deptId)?.name)} ·{" "}
                  {x.e.afterHours ? "After-hours" : "Normal"}
                </span>
              </h3>
              <p className="text-sm">
                OT <b>{fmtHours(x.ot)} h</b> (approved {fmtHours(x.approvedOt)}) · Additional{" "}
                <b>
                  {x.exDays} day(s) / {fmtHours(x.exMin)} h
                </b>{" "}
                (approved {x.approvedExDays})
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="admin-table">
                <thead className="admin-thead-sticky">
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Category</th>
                    <th scope="col">Hours</th>
                    <th scope="col">Source</th>
                    <th scope="col">Approval</th>
                    <th scope="col">Actions</th>
                    <th scope="col">Note</th>
                  </tr>
                </thead>
                <tbody>
                  {x.rows.map((r) => (
                    <tr key={r.id}>
                      <td>{prettyDate(r.d)}</td>
                      <td>
                        {OT_APPROVAL_CATEGORY_LABEL[r.category]}
                        {!r.payable && (
                          <span className="ml-1 text-xs text-muted-foreground">(non-payable)</span>
                        )}
                      </td>
                      <td>{r.min > 0 ? fmtHours(r.min) : "—"}</td>
                      <td className="text-xs text-muted-foreground">{asText(r.source)}</td>
                      <td>
                        <span
                          className={
                            r.status === "approved"
                              ? "font-semibold text-primary"
                              : r.status === "rejected"
                                ? "font-semibold text-destructive"
                                : "text-muted-foreground"
                          }
                        >
                          {asText(r.status)}
                        </span>
                      </td>
                      <td>
                        {r.kind === "holiday_ledger" || !r.payable ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            <button
                              type="button"
                              className="btn-ghost text-xs"
                              disabled={r.status === "approved"}
                              onClick={() => setStatus(r.id, "approved")}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="btn-ghost text-xs"
                              disabled={r.status === "rejected"}
                              onClick={() => setStatus(r.id, "rejected")}
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              className="btn-ghost text-xs"
                              disabled={r.status === "pending"}
                              onClick={() =>
                                useOtApprovalStore.setState((s) => ({
                                  rows: {
                                    ...s.rows,
                                    [r.id]: { ...s.rows[r.id]!, status: "pending", decidedAt: null },
                                  },
                                }))
                              }
                            >
                              Reset
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="whitespace-pre-wrap">{asText(r.note) || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
