import { expect, test } from "vitest";
import { attendanceAssessment } from "./attendance-assessment";
import { calcDay } from "./calc";
import { normalizeEmployee, useApp } from "./store";
import { emptyRec, type DayRec } from "./types";

const employee = normalizeEmployee({ id: "test", name: "Fixture" });
const dept = { id: "booking", name: "Booking", start: 480, end: 1080 };
const settings = { ...useApp.getState().settings, grace: 5, breakMin: 60, breakLeeway: 5 };
const normal = { ...emptyRec(), in: 480, out: 1110, bin: 720, bout: 780 };
const assess = (rec: DayRec) => attendanceAssessment(rec, calcDay(employee, dept, "2026-12-28", rec, settings));

test("performance defaults follow the attendance rule without erasing manual ratings", () => {
  expect(assess(normal).rating).toBe("good");
  expect(assess({ ...normal, out: null }).rating).toBe("good");
  expect(assess({ ...normal, in: 510 }).rating).toBe("average");
  expect(assess({ ...normal, bout: 810 }).rating).toBe("average");
  const both = { ...normal, in: 510, bout: 810 };
  expect(assess(both).rating).toBe("poor");
  const manual = { rating: "excellent", note: "Reviewed" } as const;
  const calc = calcDay(employee, dept, "2026-12-28", both, settings);
  expect(attendanceAssessment(both, calc, manual)).toEqual(manual);
  expect(attendanceAssessment({ ...both, status: "leave" }, calc, manual)).toEqual({
    rating: "", note: "Reviewed",
  });
});
