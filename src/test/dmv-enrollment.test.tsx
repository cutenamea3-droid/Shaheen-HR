/**
 * DMV DEL Completed + Enrolled — phase labels, no auto-enroll, plan text preserved.
 */
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { FuturePlanCell } from "@/components/tracker/FuturePlanCell";
import { setFuturePlanExpanded } from "@/lib/future-plan-expand";
import {
  applyDmvEnrollment,
  enrollmentPhase,
  enrollmentPhaseLabel,
  enrollmentPhaseLabelOf,
  matchesEnrollmentFilter,
} from "@/lib/dmv-enrollment";
import { buildComplianceHistory } from "@/lib/compliance-history";
import { buildSeed, SECTIONS, type AppData, type Row } from "@/lib/sections";
import type { FuturePlanSuggestion } from "@/lib/plan-dates";

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

function firstDmv(data: AppData): Row {
  const r = data.sections.dmv.rows[0];
  expect(r).toBeTruthy();
  return r;
}

const suggestion = (over: Partial<FuturePlanSuggestion> = {}): FuturePlanSuggestion => ({
  available: true,
  text: "I will Apply on April 23 (Friday), 2027",
  reminderDate: null,
  reminderISO: "2027-04-23",
  reminderLabel: "April 23 (Friday), 2027",
  expiryDate: null,
  expiryISO: "2027-05-07",
  expiryLabel: "May 7, 2027",
  leadDays: 14,
  wording: "apply",
  docLabel: "DMV Pull Notice",
  source: "test",
  overdue: false,
  overdueDays: null,
  suppressReapply: false,
  suppressReason: null,
  sectionId: "dmv",
  planCol: 7,
  expiryCol: 3,
  statusCol: 2,
  ...over,
});

afterEach(() => {
  cleanup();
  setFuturePlanExpanded(null);
  vi.restoreAllMocks();
});

describe("enrollmentPhase", () => {
  test("neither → DEL Pending", () => {
    expect(enrollmentPhase({})).toBe("del_pending");
    expect(enrollmentPhaseLabel("del_pending")).toBe("DEL Pending");
  });

  test("DEL only → DEL Done — Enrollment Pending", () => {
    expect(enrollmentPhase({ delCompleted: true })).toBe("enrollment_pending");
    expect(enrollmentPhaseLabel("enrollment_pending")).toBe("DEL Done — Enrollment Pending");
  });

  test("both → Enrollment Complete", () => {
    expect(enrollmentPhase({ delCompleted: true, enrolled: true })).toBe("enrollment_complete");
    expect(enrollmentPhaseLabel("enrollment_complete")).toBe("Enrollment Complete");
  });

  test("enrolled without DEL still DEL Pending", () => {
    expect(enrollmentPhase({ enrolled: true })).toBe("del_pending");
  });
});

describe("applyDmvEnrollment", () => {
  test("never auto-enrolls when DEL flips on; preserves Future Plan text", () => {
    let data = clone(buildSeed());
    const row = firstDmv(data);
    const planBefore = row.cells[7] ?? "";
    // Ensure there is plan text to protect
    data = {
      ...data,
      sections: {
        ...data.sections,
        dmv: {
          ...data.sections.dmv,
          rows: data.sections.dmv.rows.map((r) =>
            r.id === row.id
              ? { ...r, cells: r.cells.map((c, i) => (i === 7 ? "KEEP THIS PLAN EXACTLY" : c)) }
              : r,
          ),
        },
      },
    };
    data = applyDmvEnrollment(data, row.id, { delCompleted: true }, 1_700_000_000_000);
    const after = data.sections.dmv.rows.find((r) => r.id === row.id)!;
    expect(after.delCompleted).toBe(true);
    expect(after.enrolled).toBeFalsy();
    expect(after.cells[7]).toBe("KEEP THIS PLAN EXACTLY");
    expect(enrollmentPhaseLabelOf(after)).toBe("DEL Done — Enrollment Pending");
    expect(after.delEnrollmentHistory?.length).toBe(1);
    void planBefore;
  });

  test("enrolled requires DEL; clearing DEL clears enrolled", () => {
    let data = clone(buildSeed());
    const row = firstDmv(data);
    data = applyDmvEnrollment(data, row.id, { delCompleted: true }, 1);
    data = applyDmvEnrollment(data, row.id, { enrolled: true }, 2);
    let after = data.sections.dmv.rows.find((r) => r.id === row.id)!;
    expect(after.enrolled).toBe(true);
    expect(enrollmentPhase(after)).toBe("enrollment_complete");

    // Attempt enroll without DEL on a fresh row — ignored
    data = clone(buildSeed());
    const r2 = firstDmv(data);
    data = applyDmvEnrollment(data, r2.id, { enrolled: true }, 3);
    after = data.sections.dmv.rows.find((r) => r.id === r2.id)!;
    expect(after.enrolled).toBeFalsy();

    // Clear DEL clears enrolled
    data = applyDmvEnrollment(data, r2.id, { delCompleted: true, enrolled: true }, 4);
    data = applyDmvEnrollment(data, r2.id, { delCompleted: false }, 5);
    after = data.sections.dmv.rows.find((r) => r.id === r2.id)!;
    expect(after.delCompleted).toBe(false);
    expect(after.enrolled).toBe(false);
  });

  test("does not touch medical or other sections; filter matches phases", () => {
    let data = clone(buildSeed());
    const row = firstDmv(data);
    const medBefore = JSON.stringify(data.sections.medical);
    data = applyDmvEnrollment(data, row.id, { delCompleted: true }, 10);
    expect(JSON.stringify(data.sections.medical)).toBe(medBefore);
    const after = data.sections.dmv.rows.find((r) => r.id === row.id)!;
    expect(matchesEnrollmentFilter(after, "all")).toBe(true);
    expect(matchesEnrollmentFilter(after, "enrollment_pending")).toBe(true);
    expect(matchesEnrollmentFilter(after, "del_pending")).toBe(false);
    expect(matchesEnrollmentFilter(after, "enrollment_complete")).toBe(false);
  });

  test("compliance history includes DEL enrollment events", () => {
    let data = clone(buildSeed());
    const row = firstDmv(data);
    data = applyDmvEnrollment(data, row.id, { delCompleted: true }, 1_700_000_000_100);
    const events = buildComplianceHistory(data, { driverId: row.driverId });
    expect(events.some((e) => e.source === "del_enrollment_history")).toBe(true);
  });
});

describe("FuturePlanCell DMV enrollment UI", () => {
  test("shows toggles for dmv when row provided; not for medical", () => {
    const row: Row = {
      id: "r1",
      driverId: "d1",
      cells: Array(10).fill(""),
    };
    row.cells[7] = "Manual plan text";

    const { unmount } = render(
      <FuturePlanCell
        sectionId="dmv"
        rowId="r1"
        planCol={7}
        value="Manual plan text"
        onSave={() => {}}
        suggestion={suggestion()}
        row={row}
        compact
      />,
    );
    expect(screen.getByText(/My Saved Future Plan/i)).toBeTruthy();
    expect(screen.getByText("Manual plan text")).toBeTruthy();
    expect(screen.getByText("DEL Pending")).toBeTruthy();
    expect(screen.getByRole("button", { name: "DEL Completed" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enrolled" })).toBeTruthy();
    unmount();

    render(
      <FuturePlanCell
        sectionId="medical"
        rowId="r1"
        planCol={7}
        value="Medical plan"
        onSave={() => {}}
        suggestion={suggestion({ sectionId: "medical" })}
        row={row}
        compact
      />,
    );
    expect(screen.queryByRole("button", { name: "DEL Completed" })).toBeNull();
    expect(screen.queryByText("DEL Pending")).toBeNull();
  });

  test("DMV statusOptions unchanged — no DEL/Enrolled status strings", () => {
    const dmv = SECTIONS.find((s) => s.id === "dmv")!;
    expect(dmv.statusOptions).toEqual([
      "Valid",
      "Applied",
      "Invalid",
      "Missing",
      "Sign Missing",
      "Expired",
    ]);
    expect(dmv.statusOptions).not.toContain("DEL Completed");
    expect(dmv.statusOptions).not.toContain("Enrolled");
    expect(dmv.statusOptions).not.toContain("DEL Pending");
  });
});

describe("DmvEnrollmentControls interactions", () => {
  test("Enrolled button disabled until DEL Completed", () => {
    const row: Row = { id: "r1", driverId: "d1", cells: Array(10).fill("") };
    render(
      <FuturePlanCell
        sectionId="dmv"
        rowId="r1"
        planCol={7}
        value=""
        onSave={() => {}}
        suggestion={suggestion()}
        row={row}
        compact
      />,
    );
    expect(screen.getByRole("button", { name: "Enrolled" })).toBeDisabled();
  });
});
