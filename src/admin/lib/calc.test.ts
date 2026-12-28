import { describe, expect, it } from "vitest";
import { calcDay, isCompleteTimeDraft, parseTime, saturdayTargetMissMessage } from "./calc";
import { emptyRec, type Employee, type Settings } from "./types";

const s: Settings = { company: "", grace: 15, breakMin: 45, breakLeeway: 3, satTargetHours: 4, overpay: true };
const dept = { id: "d", name: "Dispatch", start: 300, end: 900 }; // 5 AM – 3 PM
const emp: Employee = { id: "e", name: "A", deptId: "d", afterHours: false, joinMonth: "2026-10", openingLeave: 0 };
const night: Employee = { ...emp, afterHours: true };
const nightDept = { id: "n", name: "Night", start: 1020, end: 180 }; // 5 PM – 3 AM
const rec = (a: string, b: string, c: string, d: string, extra = {}) => ({
  ...emptyRec(), in: parseTime(a), bin: parseTime(b), bout: parseTime(c), out: parseTime(d), ...extra,
});
const WED = "2026-10-21", SAT = "2026-10-24", SUN = "2026-10-25";

describe("attendance rules", () => {
  it("parseTime coerces non-string / null without throwing", () => {
    expect(parseTime(null as unknown as string)).toBeNull();
    expect(parseTime(undefined as unknown as string)).toBeNull();
    expect(() => parseTime(559 as unknown as string)).not.toThrow();
    expect(parseTime("5:59 AM")).toBe(5 * 60 + 59);
  });
  it("isCompleteTimeDraft blocks bare 12h clock until AM/PM (PM typing quirk)", () => {
    expect(isCompleteTimeDraft("5:00")).toBe(false);
    expect(isCompleteTimeDraft("5:00 P")).toBe(true);
    expect(isCompleteTimeDraft("5:00 PM")).toBe(true);
    expect(isCompleteTimeDraft("17:00")).toBe(true);
    expect(isCompleteTimeDraft("0:30")).toBe(true);
    expect(isCompleteTimeDraft("")).toBe(true);
  });
  it("12 min late is under grace, 16 min is late", () => {
    expect(calcDay(emp, dept, WED, rec("5:12 AM", "9:00 AM", "9:45 AM", "3:00 PM"), s).lateLevel).toBe("grace");
    expect(calcDay(emp, dept, WED, rec("5:16 AM", "9:00 AM", "9:45 AM", "3:00 PM"), s).lateLevel).toBe("late");
  });
  it("break up to 48 min is leeway, 49 is over", () => {
    expect(calcDay(emp, dept, WED, rec("5:00 AM", "9:00 AM", "9:48 AM", "3:00 PM"), s).breakLevel).toBe("leeway");
    expect(calcDay(emp, dept, WED, rec("5:00 AM", "9:00 AM", "9:49 AM", "3:00 PM"), s).breakLevel).toBe("over");
  });
  it("break is not subtracted from worked hours", () => {
    expect(calcDay(emp, dept, WED, rec("5:00 AM", "9:00 AM", "10:00 AM", "3:00 PM"), s).worked).toBe(600);
  });
  it("marked auto overtime for 5 to 5 is 2 hours", () => {
    expect(calcDay(emp, dept, WED, rec("5:00 AM", "9:00 AM", "9:45 AM", "5:00 PM", { otMarked: true }), s).overtimeMin).toBe(120);
  });
  it("unmarked overtime counts zero", () => {
    expect(calcDay(emp, dept, WED, rec("5:00 AM", "9:00 AM", "9:45 AM", "5:00 PM"), s).overtimeMin).toBe(0);
  });
  it("missing several punches counts as one miss punch", () => {
    const c = calcDay(emp, dept, WED, rec("5:00 AM", "", "", ""), s);
    expect(c.missPunch).toBe(true);
    expect(c.missing).toHaveLength(3);
  });
  it("overnight employee 5 PM to 3 AM works 10 h with no miss punch", () => {
    const c = calcDay(night, nightDept, WED, rec("5:00 PM", "11:00 PM", "12:30 AM", "3:00 AM"), s);
    expect(c.worked).toBe(600);
    expect(c.missPunch).toBe(false);
    expect(c.breakTaken).toBe(90);
  });
  it("normal employee crossing midnight is not adjusted", () => {
    expect(calcDay(emp, nightDept, WED, rec("5:00 PM", "", "", "3:00 AM", { noBreak: true }), s).worked).toBeNull();
  });
  it("Saturday: no late, target 4 h", () => {
    const c = calcDay(emp, dept, SAT, rec("6:00 AM", "", "", "10:30 AM"), s);
    expect(c.lateLevel).toBe("none");
    expect(c.missPunch).toBe(false);
    expect(c.satTargetMiss).toBe(false);
    expect(calcDay(emp, dept, SAT, rec("6:00 AM", "", "", "9:30 AM"), s).satTargetMiss).toBe(true);
  });
  it("Saturday shortfall is expressed in exact recorded minutes, not rounded decimal hours", () => {
    const fourteenShort = calcDay(emp, dept, SAT, rec("6:00 AM", "", "", "9:46 AM"), s);
    expect(fourteenShort.shortMin).toBe(14);
    expect(fourteenShort.violations).toContain(
      "Saturday target missed by 14 minutes (3h 46m worked / 4h target)",
    );
    const thirteenShort = calcDay(emp, dept, SAT, rec("6:00 AM", "", "", "9:47 AM"), s);
    expect(thirteenShort.shortMin).toBe(13);
    expect(saturdayTargetMissMessage(thirteenShort)).toBe(
      "Saturday target missed by 13 minutes (3h 47m worked / 4h target)",
    );
    const reached = calcDay(emp, dept, SAT, rec("6:00 AM", "", "", "10:00 AM"), s);
    expect(reached.satTargetMiss).toBe(false);
    expect(saturdayTargetMissMessage(reached)).toBeNull();
  });
  it("Sunday without Additional Day mark is a normal working day (not auto extra)", () => {
    const sun = calcDay(emp, dept, SUN, rec("5:00 AM", "9:00 AM", "9:45 AM", "3:00 PM"), s);
    expect(sun.extraDay).toBe(false);
    expect(sun.naturalExtraDay).toBe(false);
    expect(sun.worked).toBe(600);
    expect(calcDay(night, dept, SUN, rec("5:00 AM", "9:00 AM", "9:45 AM", "3:00 PM"), s).extraDay).toBe(false);
  });
  it.each([
    ["8:00 PM", "5:00 AM", 540],
    ["2:00 PM", "11:30 PM", 570],
    ["9:00 AM", "7:00 PM", 600],
  ])("Sunday %s–%s is clear without a scheduled start or break punches", (start, end, minutes) => {
    const c = calcDay(emp, dept, SUN, rec(start, "", "", end), s);
    expect(c.worked).toBe(minutes);
    expect(c.expected).toBe(540);
    expect(c.violations).toEqual([]);
    expect(c.overtimeMin).toBe(0);
    expect(c.extraDay).toBe(false);
  });

  it("flags an 8h59m Sunday shift and a missing punch-out", () => {
    const short = calcDay(emp, dept, SUN, rec("8:00 PM", "", "", "4:59 AM"), s);
    expect(short.shortMin).toBe(1);
    expect(short.violations).toEqual(["Sunday minimum missed by 1m"]);
    const pending = calcDay(emp, dept, SUN, rec("8:00 PM", "", "", ""), s);
    expect(pending.missing).toEqual(["out"]);
    expect(pending.missPunch).toBe(true);
    expect(pending.shortMin).toBe(0);
  });

  it("counts a verified Sunday total without requiring punch times", () => {
    const c = calcDay(emp, dept, SUN, rec("", "", "", "", {
      entryMode: "manual_override", hrVerified: true, verifiedWorkedHours: 9.5,
    }), s);
    expect(c.worked).toBe(570);
    expect(c.violations).toEqual([]);
    const short = calcDay(emp, dept, SUN, rec("", "", "", "", {
      entryMode: "manual_override", hrVerified: true, verifiedWorkedHours: 8.5,
      resolvedWarnings: ["short"],
    }), s);
    expect(short.shortMin).toBe(30);
    expect(short.violations).toEqual(["Sunday minimum missed by 30m"]);
  });

  it("Saturday after-hours with hours only is not auto Additional Day", () => {
    const c = calcDay(night, dept, SAT, rec("9:00 AM", "", "", "1:00 PM", { extraHours: 3.5 }), s);
    expect(c.extraDay).toBe(false);
    expect(c.naturalExtraDay).toBe(false);
  });
});

describe("manual additional day", () => {
  it("any weekday can be ticked as an additional day", () => {
    const r = { ...emptyRec(), in: 300, out: 600, extraMarked: true };
    const c = calcDay(emp, undefined, "2026-10-21", r, s);
    expect(c.extraDay).toBe(true);
    expect(c.extraDayMin).toBe(300);
  });
  it("Sunday becomes Additional Day only when HR marks extraMarked", () => {
    const marked = {
      ...emptyRec(),
      in: 300,
      bin: 540,
      bout: 585,
      out: 900,
      extraMarked: true,
      extraHours: 10,
    };
    const c = calcDay(emp, dept, SUN, marked, s);
    expect(c.extraDay).toBe(true);
    expect(c.extraDayMin).toBe(600);
  });
  it("Saturday after-hours Additional Day only with extraMarked + custom hours", () => {
    const c = calcDay(
      night,
      dept,
      SAT,
      rec("9:00 AM", "", "", "1:00 PM", { extraMarked: true, extraHours: 3.5 }),
      s,
    );
    expect(c.extraDay).toBe(true);
    expect(c.extraDayMin).toBe(210);
  });
  it("after-hours double shift: 20 h on Sunday = full additional day", () => {
    const c = calcDay(night, nightDept, SUN, rec("5:00 PM", "11:00 PM", "11:45 PM", "1:00 PM", { doubleShift: true }), s);
    expect(c.worked).toBe(1200);
    expect(c.extraDay).toBe(true);
    expect(c.extraDayMin).toBe(600);
  });
  it("after-hours double shift: 16 h gives 6 additional hours", () => {
    const c = calcDay(night, nightDept, WED, rec("5:00 PM", "11:00 PM", "11:45 PM", "9:00 AM", { doubleShift: true }), s);
    expect(c.extraDayMin).toBe(360);
  });
});
