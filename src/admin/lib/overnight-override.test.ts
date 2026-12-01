/**
 * 14 acceptance scenarios — Overnight shift + Manual HR Override.
 * Ghulam / After Hours 5 PM–5 AM + Automatic vs Manual permanence.
 */
import { describe, expect, it } from "vitest";
import { calcDay, fmtHours, parseTime } from "./calc";
import { shiftVariance } from "./shift-variance";
import {
  canAutoFillPunches,
  enableManualOverride,
  isOverrideProtected,
  mergePunchesRespectingOverride,
  revertToAutomatic,
} from "./attendance-override";
import { normalizeDayRec } from "./store";
import {
  DEFAULT_MACHINE_TZ,
  normalizeMachineTimeZone,
  parseMachinePunch,
  punchInstantIso,
} from "./punch-tz";
import { emptyRec, type DayRec, type Dept, type Employee, type Settings } from "./types";

const s: Settings = {
  company: "",
  grace: 15,
  breakMin: 45,
  breakLeeway: 3,
  satTargetHours: 4,
  overpay: true,
  machineTimeZone: "America/Los_Angeles",
};

const dayDept: Dept = { id: "d", name: "HR & Compliance", start: 360, end: 960 }; // 6–4
const dispatch: Dept = { id: "z", name: "Dispatch", start: 300, end: 900 }; // 5–3
const afterHoursDept: Dept = { id: "3d31tlx", name: "After Hours", start: 1020, end: 300 }; // 5 PM–5 AM

const emp: Employee = {
  id: "e",
  name: "Day",
  deptId: "d",
  afterHours: false,
  joinMonth: "2026-10",
  openingLeave: 0,
};
const ghulam: Employee = {
  id: "o4r3jvkq",
  name: "Ghulam Mujtaba",
  deptId: "3d31tlx",
  afterHours: true,
  joinMonth: "2026-10",
  openingLeave: 0,
};

const WED = "2026-10-21";
const SAT = "2026-10-24";
const SUN = "2026-10-25";

const rec = (partial: Partial<DayRec> = {}): DayRec => ({ ...emptyRec(), ...partial });
const punches = (a: string, d: string, extra: Partial<DayRec> = {}) =>
  rec({ in: parseTime(a), out: parseTime(d), noBreak: true, ...extra });

describe("14 scenarios — overnight + Manual HR Override", () => {
  it("1. Day shift exact start/end → On Time; worked = shiftLen", () => {
    const r = punches("6:00 AM", "4:00 PM");
    const c = calcDay(emp, dayDept, WED, r, s);
    const v = shiftVariance(dayDept, r, { grace: s.grace, date: WED, employee: emp });
    expect(c.worked).toBe(600);
    expect(v.onTime).toBe(true);
    expect(v.lateMin).toBe(0);
    expect(v.earlyOutMin).toBe(0);
  });

  it("2. Day early arrival (5:48 vs 6:00) → On Time (not +1428)", () => {
    const r = punches("5:48 AM", "4:00 PM");
    const v = shiftVariance(dayDept, r, { grace: s.grace, date: WED, employee: emp });
    expect(348 + 1440 - 360).toBe(1428); // old bug math
    expect(v.lateMin).toBe(0);
    expect(v.onTime).toBe(true);
  });

  it("3. Day late within grace → On Time pill / grace flag", () => {
    const r = punches("6:12 AM", "4:00 PM");
    const c = calcDay(emp, dayDept, WED, r, s);
    const v = shiftVariance(dayDept, r, { grace: s.grace, date: WED, employee: emp });
    expect(c.lateLevel).toBe("grace");
    expect(v.lateLevel).toBe("grace");
    expect(v.lateMin).toBe(0);
    expect(v.onTime).toBe(true);
  });

  it("4. Day late after grace → Late (+N)", () => {
    const r = punches("6:16 AM", "4:00 PM");
    const c = calcDay(emp, dayDept, WED, r, s);
    const v = shiftVariance(dayDept, r, { grace: s.grace, date: WED, employee: emp });
    expect(c.lateLevel).toBe("late");
    expect(v.lateMin).toBe(16);
    expect(v.onTime).toBe(false);
  });

  it("5. Day early out beyond grace → Early Out (−N)", () => {
    const r = punches("6:00 AM", "3:00 PM");
    const v = shiftVariance(dayDept, r, { grace: s.grace, date: WED, employee: emp });
    expect(v.earlyOutMin).toBe(60);
  });

  it("6. Day stay past end → no Early Out; OT only if marked", () => {
    const r = punches("6:00 AM", "5:00 PM");
    const v = shiftVariance(dayDept, r, { grace: s.grace, date: WED, employee: emp });
    const cNo = calcDay(emp, dayDept, WED, r, s);
    const cOt = calcDay(emp, dayDept, WED, { ...r, otMarked: true }, s);
    expect(v.earlyOutMin).toBe(0);
    expect(cNo.overtimeMin).toBe(0);
    expect(cOt.overtimeMin).toBe(60);
  });

  it("7. Saturday short day → no Late/Early Out chips; sat target via calc", () => {
    const r = punches("6:00 AM", "10:55 AM");
    const v = shiftVariance(dispatch, r, { grace: s.grace, date: SAT, employee: emp });
    const c = calcDay(emp, dispatch, SAT, r, s);
    expect(v.skipped).toBe(true);
    expect(v.earlyOutMin).toBe(0);
    expect(c.satTargetMiss).toBe(false); // ~4.9h > 4h target
  });

  it("8. Overnight After Hours 5 PM→5 AM on time → On Time; worked 12h", () => {
    const r = punches("5:00 PM", "5:00 AM");
    const c = calcDay(ghulam, afterHoursDept, WED, r, s);
    const v = shiftVariance(afterHoursDept, r, { grace: s.grace, date: WED, employee: ghulam });
    expect(c.worked).toBe(720);
    expect(fmtHours(c.worked!)).toBe("12.00");
    expect(v.onTime).toBe(true);
    expect(v.earlyStartMin).toBe(0);
    expect(v.earlyOutMin).toBe(0);
    // Slight early (4:50 PM) is still On Time — not Early Start anomaly
    const earlyOk = shiftVariance(
      afterHoursDept,
      punches("4:50 PM", "5:00 AM"),
      { grace: s.grace, date: WED, employee: ghulam },
    );
    expect(earlyOk.earlyStartMin).toBe(0);
    expect(earlyOk.onTime).toBe(true);
    // Out 3 min past end must wrap (not Early Out −1437)
    const pastEnd = shiftVariance(
      afterHoursDept,
      punches("5:02 PM", "5:03 AM"),
      { grace: s.grace, date: WED, employee: ghulam },
    );
    expect(pastEnd.earlyOutMin).toBe(0);
    expect(pastEnd.onTime).toBe(true);
  });

  it("9. Overnight late in + early out (5:30 PM / 4:30 AM) → Late + Early Out", () => {
    const r = punches("5:30 PM", "4:30 AM");
    const v = shiftVariance(afterHoursDept, r, { grace: s.grace, date: WED, employee: ghulam });
    const c = calcDay(ghulam, afterHoursDept, WED, r, s);
    expect(v.lateMin).toBe(30);
    expect(v.earlyOutMin).toBe(30);
    expect(c.lateMin).toBe(30);
  });

  it("10. Ghulam-shaped 10:00 AM→1:15 AM → 15.25h, Early Out −225, Early Start; Manual Override preserves originals", () => {
    const r = punches("10:00 AM", "1:15 AM", { otMarked: true, otMode: "custom", otHours: 5 });
    const c = calcDay(ghulam, afterHoursDept, WED, r, s);
    const v = shiftVariance(afterHoursDept, r, { grace: s.grace, date: WED, employee: ghulam });
    expect(c.worked).toBe(915); // 15.25h
    expect(fmtHours(c.worked!)).toBe("15.25");
    expect(v.earlyOutMin).toBe(225);
    expect(v.earlyStartMin).toBe(420); // 5 PM − 10 AM
    expect(v.onTime).toBe(false);
    expect(c.flags.some((f) => f.startsWith("Early start"))).toBe(true);

    const overridden = enableManualOverride(
      { ...r, in: parseTime("5:00 PM"), out: parseTime("5:00 AM") },
      { reason: "Corrected AM/PM paste from ZKBioLink", by: "hr@shaheen.test" },
    );
    // Snapshot originals from pre-edit machine times: enable after editing loses originals —
    // correct flow: snapshot before edit
    const snapped = enableManualOverride(r, {
      reason: "Corrected AM/PM paste from ZKBioLink",
      by: "hr@shaheen.test",
    });
    const verified = {
      ...snapped,
      in: parseTime("5:00 PM"),
      out: parseTime("5:00 AM"),
      punchInAt: punchInstantIso(WED, parseTime("5:00 PM"), s.machineTimeZone!),
      punchOutAt: punchInstantIso(WED, parseTime("5:00 AM"), s.machineTimeZone!),
    };
    expect(snapped.originalIn).toBe(600);
    expect(snapped.originalOut).toBe(75);
    expect(verified.entryMode).toBe("manual_override");
    const c2 = calcDay(ghulam, afterHoursDept, WED, verified, s);
    const v2 = shiftVariance(afterHoursDept, verified, { grace: s.grace, date: WED, employee: ghulam });
    expect(c2.worked).toBe(720);
    expect(v2.onTime).toBe(true);
    expect(v2.earlyStartMin).toBe(0);
    expect(overridden.overrideReason).toBeTruthy();
  });

  it("11. Sunday is normal working day unless HR marks Additional Day", () => {
    const dayR = punches("6:00 AM", "4:00 PM");
    const nightR = punches("5:00 PM", "5:00 AM");
    expect(calcDay(emp, dayDept, SUN, dayR, s).extraDay).toBe(false);
    expect(calcDay(emp, dayDept, SUN, dayR, s).naturalExtraDay).toBe(false);
    expect(calcDay(emp, dayDept, SUN, { ...dayR, extraMarked: true }, s).extraDay).toBe(true);
    const night = calcDay(ghulam, afterHoursDept, SUN, nightR, s);
    expect(night.naturalExtraDay).toBe(false);
    expect(night.extraDay).toBe(false);
    expect(night.worked).toBe(720);
  });

  it("12. After-hours Saturday Additional Day only with extraMarked + custom hours", () => {
    const r = punches("9:00 AM", "1:00 PM", { extraHours: 3.5 });
    expect(calcDay(ghulam, afterHoursDept, SAT, r, s).extraDay).toBe(false);
    const marked = punches("9:00 AM", "1:00 PM", { extraMarked: true, extraHours: 3.5 });
    const c = calcDay(ghulam, afterHoursDept, SAT, marked, s);
    expect(c.extraDay).toBe(true);
    expect(c.extraDayMin).toBe(210);
    expect(c.naturalExtraDay).toBe(false);
  });

  it("13. Double shift (20h / 16h) → additional day hours; OT not double-counted", () => {
    const r20 = punches("5:00 PM", "1:00 PM", { doubleShift: true, otMarked: true, otHours: 8 });
    const c20 = calcDay(ghulam, afterHoursDept, SUN, r20, s);
    expect(c20.worked).toBe(1200);
    expect(c20.extraDay).toBe(true);
    expect(c20.extraDayMin).toBe(480); // 20h − 12h shift
    expect(c20.overtimeMin).toBe(0); // OT cleared — no double count

    const r16 = punches("5:00 PM", "9:00 AM", { doubleShift: true });
    const c16 = calcDay(ghulam, afterHoursDept, WED, r16, s);
    expect(c16.extraDayMin).toBe(240); // 16h − 12h = 4h... wait nightDept was 10h in old test
    // After Hours 5PM–5AM = 12h shift; 5PM→9AM = 16h → extra 4h = 240
    expect(c16.overtimeMin).toBe(0);
  });

  it("14. Manual Override approved → re-fill/re-paste must not silently overwrite; audit who/why/when; Automatic uses calc", () => {
    const machine = punches("10:00 AM", "1:15 AM");
    const locked = enableManualOverride(
      { ...machine, in: parseTime("5:00 PM"), out: parseTime("5:00 AM") },
      { reason: "Verified overnight from device log", by: "owner@shaheen.test", at: 1_700_000_000_000 },
    );
    // Proper snapshot: enable on machine first then set verified
    const step1 = enableManualOverride(machine, {
      reason: "Verified overnight from device log",
      by: "owner@shaheen.test",
      at: 1_700_000_000_000,
    });
    const locked2: DayRec = {
      ...step1,
      in: parseTime("5:00 PM")!,
      out: parseTime("5:00 AM")!,
    };
    expect(isOverrideProtected(locked2)).toBe(true);
    expect(canAutoFillPunches(locked2)).toBe(false);
    expect(locked2.overrideBy).toBe("owner@shaheen.test");
    expect(locked2.overrideReason).toContain("Verified overnight");
    expect(locked2.overrideAt).toBe(1_700_000_000_000);
    expect(locked2.originalIn).toBe(600);

    const merged = mergePunchesRespectingOverride(locked2, {
      in: parseTime("12:00 PM"),
      out: parseTime("2:00 AM"),
      note: "import attempt",
    });
    expect(merged.in).toBe(parseTime("5:00 PM"));
    expect(merged.out).toBe(parseTime("5:00 AM"));
    expect(merged.note).toBe("import attempt");

    const healed = normalizeDayRec(locked2);
    expect(healed.entryMode).toBe("manual_override");
    expect(healed.originalIn).toBe(600);
    expect(healed.overrideBy).toBe("owner@shaheen.test");

    const auto = revertToAutomatic(locked2);
    expect(auto.entryMode).toBe("automatic");
    expect(auto.in).toBe(600); // restored original machine
    expect(locked.entryMode).toBe("manual_override"); // sanity on alternate path
  });
});

describe("punch timezone helpers", () => {
  it("defaults machine TZ to America/Los_Angeles", () => {
    expect(normalizeMachineTimeZone(undefined)).toBe(DEFAULT_MACHINE_TZ);
    expect(normalizeMachineTimeZone("Asia/Karachi")).toBe("Asia/Karachi");
  });

  it("parses clock-only and dated ZKBioLink pastes", () => {
    expect(parseMachinePunch("10:00 PM").minutes).toBe(22 * 60);
    const dated = parseMachinePunch("2026-10-21 22:00:00", { timeZone: "America/Los_Angeles" });
    expect(dated.minutes).toBe(22 * 60);
    expect(dated.at).toBeTruthy();
    expect(dated.dateISO).toBe("2026-10-21");
  });

  it("builds unambiguous ISO for attendance date + minutes", () => {
    const iso = punchInstantIso(WED, 1020, "America/Los_Angeles");
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
