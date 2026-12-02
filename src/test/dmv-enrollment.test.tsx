/**
 * DMV DEL + Enrolled — independent compact pills, plan text preserved.
 */
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FuturePlanCell } from "@/components/tracker/FuturePlanCell";
import { DmvEnrollmentControls } from "@/components/tracker/DmvEnrollmentControls";
import { setFuturePlanExpanded } from "@/lib/future-plan-expand";
import {
  applyDmvEnrollment,
  enrollmentPhase,
  enrollmentPhaseLabel,
  enrollmentPhaseLabelOf,
  healEnrollmentFilter,
  matchesEnrollmentFilter,
} from "@/lib/dmv-enrollment";
import { buildComplianceHistory } from "@/lib/compliance-history";
import { buildSeed, SECTIONS, type AppData, type Row } from "@/lib/sections";
import type { FuturePlanSuggestion } from "@/lib/plan-dates";
import * as store from "@/lib/store";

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
  test("neither → Neither", () => {
    expect(enrollmentPhase({})).toBe("del_pending");
    expect(enrollmentPhaseLabel("del_pending")).toBe("Neither");
  });

  test("DEL only → DEL", () => {
    expect(enrollmentPhase({ delCompleted: true })).toBe("enrollment_pending");
    expect(enrollmentPhaseLabel("enrollment_pending")).toBe("DEL");
  });

  test("Enrolled only → Enrolled", () => {
    expect(enrollmentPhase({ enrolled: true })).toBe("enrolled_only");
    expect(enrollmentPhaseLabel("enrolled_only")).toBe("Enrolled");
  });

  test("both → DEL + Enrolled", () => {
    expect(enrollmentPhase({ delCompleted: true, enrolled: true })).toBe("enrollment_complete");
    expect(enrollmentPhaseLabel("enrollment_complete")).toBe("DEL + Enrolled");
  });
});

describe("healEnrollmentFilter", () => {
  test("accepts compact ids and heals legacy workflow ids to all", () => {
    expect(healEnrollmentFilter("all")).toBe("all");
    expect(healEnrollmentFilter("del")).toBe("del");
    expect(healEnrollmentFilter("enrolled")).toBe("enrolled");
    expect(healEnrollmentFilter("del_pending")).toBe("all");
    expect(healEnrollmentFilter("enrollment_pending")).toBe("all");
    expect(healEnrollmentFilter("enrollment_complete")).toBe("all");
    expect(healEnrollmentFilter(undefined)).toBe("all");
  });
});

describe("applyDmvEnrollment", () => {
  test("never auto-enrolls when DEL flips on; preserves Future Plan text", () => {
    let data = clone(buildSeed());
    const row = firstDmv(data);
    const planBefore = row.cells[7] ?? "";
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
    expect(enrollmentPhaseLabelOf(after)).toBe("DEL");
    expect(after.delEnrollmentHistory?.length).toBe(1);
    expect(after.delCompletedDate).toBe("2023-11-14");
    void planBefore;
  });

  test("toggles are independent — Enrolled without DEL; clearing DEL keeps Enrolled", () => {
    let data = clone(buildSeed());
    const row = firstDmv(data);

    // Enrolled alone is allowed
    data = applyDmvEnrollment(data, row.id, { enrolled: true }, 3);
    let after = data.sections.dmv.rows.find((r) => r.id === row.id)!;
    expect(after.enrolled).toBe(true);
    expect(after.delCompleted).toBeFalsy();
    expect(enrollmentPhase(after)).toBe("enrolled_only");

    // Both on
    data = applyDmvEnrollment(data, row.id, { delCompleted: true }, 4);
    after = data.sections.dmv.rows.find((r) => r.id === row.id)!;
    expect(after.delCompleted).toBe(true);
    expect(after.enrolled).toBe(true);
    expect(enrollmentPhase(after)).toBe("enrollment_complete");

    // Clear DEL keeps Enrolled
    data = applyDmvEnrollment(data, row.id, { delCompleted: false }, 5);
    after = data.sections.dmv.rows.find((r) => r.id === row.id)!;
    expect(after.delCompleted).toBe(false);
    expect(after.enrolled).toBe(true);
    expect(enrollmentPhase(after)).toBe("enrolled_only");
  });

  test("does not touch medical; compact filter matches DEL / Enrolled flags", () => {
    let data = clone(buildSeed());
    const row = firstDmv(data);
    const medBefore = JSON.stringify(data.sections.medical);
    data = applyDmvEnrollment(data, row.id, { delCompleted: true }, 10);
    expect(JSON.stringify(data.sections.medical)).toBe(medBefore);
    const after = data.sections.dmv.rows.find((r) => r.id === row.id)!;
    expect(matchesEnrollmentFilter(after, "all")).toBe(true);
    expect(matchesEnrollmentFilter(after, "del")).toBe(true);
    expect(matchesEnrollmentFilter(after, "enrolled")).toBe(false);

    data = applyDmvEnrollment(data, row.id, { enrolled: true }, 11);
    const both = data.sections.dmv.rows.find((r) => r.id === row.id)!;
    expect(matchesEnrollmentFilter(both, "del")).toBe(true);
    expect(matchesEnrollmentFilter(both, "enrolled")).toBe(true);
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
  test("shows compact pills for dmv when row provided; not for medical", () => {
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
    expect(screen.queryByText("DEL Pending")).toBeNull();
    expect(screen.queryByText(/Follow-up/i)).toBeNull();
    expect(screen.queryByLabelText(/DEL date/i)).toBeNull();
    expect(screen.getByRole("button", { name: "DEL" })).toBeTruthy();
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
    expect(screen.queryByRole("button", { name: "DEL" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Enrolled" })).toBeNull();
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
  test("Enrolled is enabled without DEL; both pills toggle independently", () => {
    const setSpy = vi.spyOn(store, "setDmvEnrollment").mockImplementation(() => {});
    const row: Row = { id: "r1", driverId: "d1", cells: Array(10).fill("") };
    render(<DmvEnrollmentControls row={row} compact />);

    const delBtn = screen.getByRole("button", { name: "DEL" });
    const enBtn = screen.getByRole("button", { name: "Enrolled" });
    expect(enBtn).not.toBeDisabled();
    expect(delBtn).toHaveAttribute("aria-pressed", "false");
    expect(enBtn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(enBtn);
    expect(setSpy).toHaveBeenCalledWith("r1", { enrolled: true });

    fireEvent.click(delBtn);
    expect(setSpy).toHaveBeenCalledWith("r1", { delCompleted: true });
  });

  test("ON pills show pressed state with checkmark path", () => {
    const row: Row = {
      id: "r2",
      driverId: "d2",
      cells: Array(10).fill(""),
      delCompleted: true,
      enrolled: true,
    };
    render(<DmvEnrollmentControls row={row} />);
    expect(screen.getByRole("button", { name: "DEL" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Enrolled" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("Reset clears DEL and Enrolled together", () => {
    const setSpy = vi.spyOn(store, "setDmvEnrollment").mockImplementation(() => {});
    const row: Row = {
      id: "r3",
      driverId: "d3",
      cells: Array(10).fill(""),
      delCompleted: true,
      enrolled: false,
    };
    render(<DmvEnrollmentControls row={row} compact />);
    const reset = screen.getByRole("button", { name: "Reset DEL and Enrolled" });
    fireEvent.click(reset);
    expect(setSpy).toHaveBeenCalledWith("r3", { delCompleted: false, enrolled: false });
  });

  test("Reset hidden when both DEL and Enrolled are off", () => {
    const row: Row = { id: "r4", driverId: "d4", cells: Array(10).fill("") };
    render(<DmvEnrollmentControls row={row} compact />);
    expect(screen.queryByRole("button", { name: "Reset DEL and Enrolled" })).toBeNull();
  });
});
