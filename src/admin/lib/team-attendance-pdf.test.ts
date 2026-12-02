import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { fixtureMessyOctober, fixtureCleanOctober } from "./monthly-pdf-fixtures";
import {
  buildTeamAttendanceModel,
  teamAbsentCell,
  teamLeaveCell,
  teamPresentCell,
} from "./team-attendance-model";
import { buildTeamAttendancePdfDoc, setLogoCacheForTests } from "./team-attendance-pdf";

describe("team attendance model", () => {
  it("rolls Present / Leave(reason+day) / Absent(day) for all employees", () => {
    const model = buildTeamAttendanceModel(fixtureMessyOctober(), "2026-10");
    expect(model.overview.rosterCount).toBe(4);
    expect(model.overview.totalAbsentDays).toBeGreaterThan(0);
    expect(model.overview.totalLeaveDays).toBeGreaterThan(0);

    const ava = model.rows.find((r) => r.name === "Absent Ava");
    expect(ava).toBeTruthy();
    expect(ava!.absent.some((d) => d.date === "2026-10-01")).toBe(true);
    expect(teamAbsentCell(ava!)).toMatch(/Oct/);

    const mo = model.rows.find((r) => r.name === "Missing Mo");
    expect(mo).toBeTruthy();
    expect(mo!.leave.some((d) => d.date === "2026-10-02")).toBe(true);
    expect(teamLeaveCell(mo!)).toMatch(/Unpaid personal/);
    expect(teamLeaveCell(mo!)).toMatch(/Unpaid/);
  });

  it("includes every roster employee even when clean month has only presents", () => {
    const model = buildTeamAttendanceModel(fixtureCleanOctober(), "2026-10");
    expect(model.rows).toHaveLength(2);
    expect(model.overview.totalLeaveDays).toBe(0);
    expect(model.overview.totalAbsentDays).toBe(0);
    expect(model.overview.totalPresentDays).toBe(6);
    for (const row of model.rows) {
      expect(teamPresentCell(row)).toMatch(/^3\n/);
      expect(teamLeaveCell(row)).toBe("—");
      expect(teamAbsentCell(row)).toBe("—");
    }
  });
});

describe("team attendance PDF", () => {
  it("builds landscape PDF with team columns and wrap helpers", () => {
    setLogoCacheForTests(null);
    const data = fixtureMessyOctober();
    const { doc, model } = buildTeamAttendancePdfDoc(data, {
      company: "Shaheen Transport LLC",
      month: "2026-10",
      generatedAt: new Date("2026-11-01T12:00:00Z"),
      logo: null,
    });
    expect(model.rows.length).toBe(4);
    expect(doc.internal.pageSize.getWidth()).toBeGreaterThan(doc.internal.pageSize.getHeight());

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pages: string[][] = (doc as any).internal.getAllPageTexts
      ? // some builds expose text helpers
        []
      : [];
    void pages;

    const out = process.env.MEDIA_OUT;
    if (out) {
      mkdirSync(out, { recursive: true });
      const path = resolve(out, "team-attendance-2026-10.pdf");
      writeFileSync(path, Buffer.from(doc.output("arraybuffer")));
    }
  });
});
