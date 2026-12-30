import { companyOffApplies } from "./company-holiday-attendance";
import { calcDay } from "./calc";
import { shiftVariance } from "./shift-variance";
import { resolveDeptAsOf } from "./shift-assignment";
import { moveDay, shiftDue, workingDay, type AccountData, type Source } from "@/lib/accountability/model";
import type { CompanyOffEvent } from "./company-off-store";
import type { DayRec, Dept, Employee, Settings } from "./types";

export function attendanceSources(
  data: AccountData, today: string, employees: Employee[], depts: Dept[],
  records: Record<string, Record<string, DayRec>>, settings: Settings, holidays: CompanyOffEvent[],
): Source[] {
  const sources: Source[] = [];
  for (let day = data.enabledFrom; day <= today; day = moveDay(day, 1)) {
    const due = shiftDue(day, data.settings.end, data.settings);
    const holiday = holidays.find((event) => event.date === day);
    for (const employee of employees) {
      if (employee.inactive || day.slice(0, 7) < employee.joinMonth) continue;
      const rec = records[day]?.[employee.id];
      const meta = { day, due, category: "HR" as const };
      if (!rec) {
        if (workingDay(day, data.settings) && (!holiday || !companyOffApplies(holiday, employee))) {
          sources.push({ ...meta, key: `attendance:${day}:${employee.id}`, name: `Enter attendance — ${employee.name}`,
            description: "No attendance record has been entered for this employee.", priority: "High", target: "missing-attendance" });
        }
        continue;
      }
      const dept = resolveDeptAsOf(employee, depts, day);
      const calc = calcDay(employee, dept, day, rec, settings);
      const variance = shiftVariance(dept, rec, { grace: settings.grace, date: day, employee });
      const findings = [];
      if (rec.status === "absent") findings.push("Absence");
      if (calc.lateLevel === "late") findings.push(`Late by ${calc.lateMin} minutes`);
      if (variance.earlyOutMin > 0) findings.push(`Early departure by ${variance.earlyOutMin} minutes`);
      if (calc.breakLevel === "over") findings.push(`Overbreak by ${calc.overBreak} minutes`);
      if (calc.violations.includes("Miss punch")) findings.push("Missed punch");
      if (findings.length) sources.push({ ...meta, key: `finding:${day}:${employee.id}`, name: `Attendance follow-up — ${employee.name}`,
        description: findings.join(" · "), action: "finding", priority: rec.status === "absent" ? "High" : "Normal", target: "performance" });
    }
  }
  return sources;
}
