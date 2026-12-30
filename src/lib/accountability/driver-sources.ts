import { analyzeRow } from "@/lib/alerts";
import { isCompanyDriver } from "@/lib/driver-meta";
import { allComplianceDriverIds } from "@/lib/driver-selectors";
import { cellsOf, driverEmploymentStatus, headersOf, rowsOf, SECTIONS, type AppData } from "@/lib/sections";
import { shiftDue, validDay, type AccountData, type Source, type WorkItem } from "./model";

export function activeDriverTaskScope(data: AppData) {
  const drivers = new Set(allComplianceDriverIds(data).filter((id) =>
    isCompanyDriver(data, id) && driverEmploymentStatus(data, id) === "Active"));
  const targets = new Set<string>();
  for (const section of SECTIONS) {
    if (section.id === "inactive") continue;
    for (const row of rowsOf(data.sections[section.id])) {
      if (drivers.has(row.driverId)) targets.add(`${section.id}/${row.id}`);
    }
  }
  return { drivers, targets };
}

/** Stored tasks use row targets. User-created and general shift tasks remain available. */
export function activeDriverWork(scope: ReturnType<typeof activeDriverTaskScope>, task: WorkItem) {
  return !task.sourceKey || (!!task.target && scope.targets.has(task.target));
}

export function driverSources(
  account: AccountData, day: string, data: AppData, active = activeDriverTaskScope(data),
): Source[] {
  const tasks: Source[] = [];
  const deadlines = new Map<string, string>();
  function deadlineAt(date: string) {
    const saved = deadlines.get(date);
    if (saved) return saved;
    const due = shiftDue(date, account.settings.end, account.settings);
    deadlines.set(date, due);
    return due;
  }
  const scope = new Set(["dmv", "queries", "medical", "ssccdl", "docs"]);
  for (const section of SECTIONS) {
    if (!scope.has(section.id)) continue;
    const stored = data.sections[section.id];
    if (!stored) continue;
    const headers = headersOf(stored);
    for (const row of stored.rows) {
      if (!active.drivers.has(row.driverId)) continue;
      const cells = cellsOf(row);
      const driver = (cells[0] || "").trim();
      if (!driver) continue;
      const { issues } = analyzeRow(section, headers, row);
      const byDocument = new Map<number, typeof issues>();
      const activeIssues = issues.filter((i) => i.tone === "danger" || i.tone === "warn" || i.tone === "sign" || (i.tone === "info" && /applied/i.test(i.label)));
      for (const issue of activeIssues) {
        let col = issue.col;
        if (section.id === "dmv" && [2, 3, 4].includes(col)) col = 3;
        if (section.id === "queries" && [1, 3].includes(col)) col++;
        if (section.id === "medical" && col === 1) col = 2;
        if (section.id === "ssccdl" && col === 2) col = 3;
        byDocument.set(col, [...(byDocument.get(col) ?? []), issue]);
      }
      const target = `${section.id}/${row.id}`;
      for (const [col, issues] of byDocument) {
        const critical = issues.some((i) => i.tone === "danger");
        const expiration = (cells[col] || "").trim();
        const deadline = section.types[col] === "date" && validDay(expiration) && !issues.some((i) => /missing|invalid/i.test(i.label)) ? expiration : day;
        tasks.push({ key: `${section.id}:${row.id}:${col}`, name: `${driver} · ${headers[col] || section.short}`,
          description: issues.map((i) => i.label).join(" · "), category: "Driver Compliance",
          day, due: deadlineAt(deadline), priority: critical ? "Critical" : "High", target });
      }
      if (section.types.some((type, col) => type === "tempnote" && !!cells[col]?.trim())) {
        tasks.push({ key: `${section.id}:${row.id}:temporary-note`, name: `${driver} · temporary note`,
          description: `Review the temporary note in ${section.title}.`, category: "Driver Compliance",
          day, due: deadlineAt(day), priority: "Normal", target });
      }
    }
  }
  return tasks;
}
