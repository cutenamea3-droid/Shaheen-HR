import { describe, expect, it } from "vitest";
import {
  attendanceRecFingerprint,
  classifyAttendanceRow,
  matchesAttRowFilter,
  summarizeAttRowStatuses,
} from "./attendance-row-status";
import type { DayCalc } from "./calc";
import type { DayRec } from "./types";

const baseCalc = (over: Partial<DayCalc> = {}): DayCalc => ({
  isSat: false,
  isSun: false,
  shiftLen: 600,
  worked: null,
  expected: 600,
  lateMin: 0,
  lateLevel: "none",
  breakTaken: null,
  overBreak: 0,
  breakLevel: "none",
  missing: [],
  missPunch: false,
  satTargetMiss: false,
  overtimeMin: 0,
  extraDay: false,
  extraDayMin: 0,
  shortMin: 0,
  flags: [],
  violations: [],
  ...over,
});

const rec = (over: Partial<DayRec> = {}): DayRec => ({
  status: "present",
  in: null,
  bin: null,
  bout: null,
  out: null,
  noBreak: false,
  otMarked: false,
  otMode: "auto",
  otHours: 0,
  extraHours: null,
  leavePaid: true,
  halfReason: "",
  note: "",
  ...over,
});

describe("attendance-row-status", () => {
  it("not entered when no record — Present dropdown alone does not create a record", () => {
    const s = classifyAttendanceRow({ rec: undefined, calc: baseCalc() });
    expect(s.kind).toBe("not_entered");
    expect(s.label).toBe("NOT ENTERED");
    expect(s.tone).toBe("not-entered");
  });

  it("status-only present (no punches) is incomplete, not complete", () => {
    const s = classifyAttendanceRow({
      rec: rec({ status: "present" }),
      calc: baseCalc(),
    });
    expect(s.kind).toBe("in_progress");
    expect(s.label).toBe("INCOMPLETE");
  });

  it("in without out → IN PROGRESS", () => {
    const s = classifyAttendanceRow({
      rec: rec({ in: 360, out: null }),
      calc: baseCalc({ worked: null, missing: ["out"], missPunch: true }),
    });
    expect(s.kind).toBe("in_progress");
    expect(s.label).toBe("IN PROGRESS");
  });

  it("complete punches → COMPLETE", () => {
    const s = classifyAttendanceRow({
      rec: rec({ in: 360, out: 960 }),
      calc: baseCalc({ worked: 600 }),
    });
    expect(s.kind).toBe("complete");
    expect(s.label).toBe("COMPLETE");
    expect(s.countsAsCompleted).toBe(true);
  });

  it("manual HR verified → HR VERIFIED", () => {
    const s = classifyAttendanceRow({
      rec: rec({
        entryMode: "manual_override",
        hrVerified: true,
        verifiedWorkedHours: 10,
        in: 360,
        out: 960,
      }),
      calc: baseCalc({ worked: 600, manualWorked: true, hrVerified: true }),
    });
    expect(s.kind).toBe("hr_verified");
    expect(s.label).toBe("HR VERIFIED");
  });

  it("leave / absent / company off are not NOT ENTERED", () => {
    expect(classifyAttendanceRow({ rec: rec({ status: "leave" }), calc: baseCalc() }).label).toBe("PAID LEAVE");
    expect(classifyAttendanceRow({ rec: rec({ status: "absent" }), calc: baseCalc() }).kind).toBe("absent");
    expect(classifyAttendanceRow({ rec: rec({ status: "company_off" }), calc: baseCalc() }).kind).toBe(
      "company_off",
    );
  });

  it("provisional is blue bucket, not complete", () => {
    const s = classifyAttendanceRow({
      rec: rec({ provisional: true, status: "present", in: 360 }),
      calc: baseCalc(),
    });
    expect(s.kind).toBe("provisional");
    expect(s.label).toBe("PROVISIONAL");
    expect(s.countsAsCompleted).toBe(false);
  });

  it("dirty shows UNSAVED but keeps kind for filters", () => {
    const s = classifyAttendanceRow({
      rec: rec({ in: 360, out: 960 }),
      calc: baseCalc({ worked: 600 }),
      dirty: true,
    });
    expect(s.label).toBe("UNSAVED");
    expect(s.tone).toBe("unsaved");
    expect(s.kind).toBe("complete");
    expect(matchesAttRowFilter(s, "completed")).toBe(true);
  });

  it("counters do not double-count HR Verified in totals", () => {
    const statuses = [
      classifyAttendanceRow({ rec: undefined, calc: baseCalc() }),
      classifyAttendanceRow({
        rec: rec({ entryMode: "manual_override", hrVerified: true, verifiedWorkedHours: 8 }),
        calc: baseCalc({ worked: 480 }),
      }),
      classifyAttendanceRow({
        rec: rec({ in: 360, out: 960 }),
        calc: baseCalc({ worked: 600 }),
      }),
      classifyAttendanceRow({
        rec: rec({ in: 360 }),
        calc: baseCalc({ missPunch: true, missing: ["out"] }),
      }),
      classifyAttendanceRow({
        rec: rec({ provisional: true }),
        calc: baseCalc(),
      }),
    ];
    const c = summarizeAttRowStatuses(statuses);
    expect(c.total).toBe(5);
    expect(c.notEntered).toBe(1);
    expect(c.hrVerified).toBe(1);
    expect(c.completed).toBe(2); // hr verified + complete
    expect(c.inProgress).toBe(1);
    expect(c.provisional).toBe(1);
    expect(c.notEntered + c.inProgress + c.provisional + c.completed).toBe(5);
  });

  it("fingerprint changes when punches change", () => {
    const a = attendanceRecFingerprint(rec({ in: 360 }));
    const b = attendanceRecFingerprint(rec({ in: 360, out: 960 }));
    expect(a).not.toBe(b);
    expect(attendanceRecFingerprint(undefined)).toBe("");
  });
});
