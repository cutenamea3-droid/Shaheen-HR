import { expect, test } from "vitest";
import {
  analyzeRow,
  fleetExpiredIssueCount,
  isExpiredIssue,
  isMissingIssue,
  rowIssueBorderKind,
  smartAlertCounts,
  sortIssuesWorstFirst,
  type Issue,
} from "@/lib/alerts";
import { healWorkCenterFilter } from "@/lib/alerts-work-center";
import { buildSeed, headersOf, type Row } from "@/lib/sections";
import { SECTIONS } from "@/lib/sections";

function row(partial: Partial<Row> & { cells: string[] }): Row {
  const r: Row = {
    id: partial.id ?? "r1",
    driverId: partial.driverId ?? "d1",
    cells: partial.cells,
  };
  if (partial.addedAt != null) r.addedAt = partial.addedAt;
  if (partial.enrolled != null) r.enrolled = partial.enrolled;
  if (partial.delCompleted != null) r.delCompleted = partial.delCompleted;
  if (partial.annualQueryType !== undefined) r.annualQueryType = partial.annualQueryType;
  return r;
}

function iso(offset: number) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

test("isExpiredIssue vs isMissingIssue and worst-first sort", () => {
  const issues: Issue[] = [
    { tone: "note", label: "Note: hello", col: 5 },
    { tone: "warn", label: "Medical expires in 3d", col: 2 },
    { tone: "danger", label: "CDL missing", col: 2 },
    { tone: "danger", label: "DMV expired 2d ago", col: 3 },
    { tone: "info", label: "Applied remaining 5d", col: 2 },
  ];
  expect(isExpiredIssue(issues[3]!)).toBe(true);
  expect(isMissingIssue(issues[2]!)).toBe(true);
  expect(isExpiredIssue(issues[2]!)).toBe(false);
  const sorted = sortIssuesWorstFirst(issues).map((i) => i.label);
  expect(sorted[0]).toMatch(/expired/i);
  expect(sorted[1]).toMatch(/missing/i);
  expect(rowIssueBorderKind(issues)).toBe("expired");
  expect(rowIssueBorderKind([{ tone: "danger", label: "SSN missing", col: 5 }])).toBe("missing");
  expect(rowIssueBorderKind([{ tone: "note", label: "Notes: note", col: 5 }])).toBe("note");
  expect(rowIssueBorderKind([{ tone: "warn", label: "expires in 2d", col: 2 }])).toBe("warn");
});

test("healWorkCenterFilter accepts expired deep-link", () => {
  expect(healWorkCenterFilter("expired")).toBe("expired");
  expect(healWorkCenterFilter("expiring_soon")).toBe("expiring_soon");
  expect(healWorkCenterFilter("bogus")).toBe("all");
  expect(healWorkCenterFilter(undefined)).toBe("all");
});

test("fleetExpiredIssueCount counts expired-date issues only", () => {
  const data = buildSeed();
  for (const id of ["dmv", "medical", "queries", "ssccdl"] as const) {
    data.sections[id].rows = [];
  }
  data.sections.medical.rows = [
    row({
      id: "e1",
      driverId: "de",
      cells: ["Expired Doc", "Valid", iso(-5), "", "", "Active", "", ""],
    }),
    row({
      id: "m1",
      driverId: "dm",
      cells: ["Missing Doc", "Valid", "", "", "", "Active", "", ""],
    }),
    row({
      id: "ok",
      driverId: "dok",
      cells: ["Ok Doc", "Valid", iso(90), "", "", "Active", "", ""],
    }),
  ];
  expect(fleetExpiredIssueCount(data)).toBe(1);
  const counts = smartAlertCounts(data);
  expect(counts.expired).toBeGreaterThanOrEqual(1);
});

test("Enrolled ON + expired Pull Notice adds warn issue", () => {
  const def = SECTIONS.find((s) => s.id === "dmv")!;
  const data = buildSeed();
  const r = row({
    id: "dmv-enr",
    driverId: "denr",
    enrolled: true,
    cells: ["Enrolled Driver", "CA", "Valid", iso(-3), "NONE", "", "Active", "", "CA", ""],
  });
  data.sections.dmv.rows = [r];
  const { issues } = analyzeRow(def, headersOf(data.sections.dmv), r);
  expect(issues.some((i) => /Enrolled ON — Pull Notice expired/i.test(i.label))).toBe(true);
  expect(issues.some(isExpiredIssue)).toBe(true);
});

test("section short prefix labels stay compact", () => {
  for (const def of SECTIONS.filter((s) => s.inWizard)) {
    expect(def.short.length).toBeGreaterThan(0);
    expect(def.short.length).toBeLessThanOrEqual(10);
  }
});
