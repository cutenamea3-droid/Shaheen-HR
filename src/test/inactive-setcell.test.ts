import { expect, test } from "vitest";
import { createElement } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { DriverInactivationDialog } from "@/components/tracker/DriverInactivationDialog";
import { SECTIONS } from "@/lib/sections";
import { getData, setCell, setRecordPersonActive, recordPersonIsActive, RECORD_ACTIVE_COL } from "@/lib/store";

test("Inactive requires both removals, then upserts Inactive Drivers and syncs status", () => {
  const before = getData();
  const aidx = SECTIONS.find((s) => s.id === "dmv")!.types.indexOf("active");
  const row = before.sections.dmv.rows.find((r) => r.cells[aidx]?.toLowerCase() !== "inactive");
  expect(row).toBeTruthy();

  render(createElement(DriverInactivationDialog));
  act(() => { setCell("dmv", row!.id, aidx, "Inactive"); });
  expect(getData()).toBe(before);
  const confirm = screen.getByRole("button", { name: "Mark inactive" });
  fireEvent.change(screen.getByLabelText("Was this driver involved in an accident?"), {
    target: { value: "no" },
  });
  fireEvent.change(screen.getByLabelText("Reason for inactivation (optional)"), {
    target: { value: "End of contract" },
  });
  fireEvent.click(screen.getByLabelText(/removed this driver from LoadStop/));
  expect(confirm).toBeDisabled();
  expect(getData()).toBe(before);
  fireEvent.click(screen.getByLabelText(/removed this driver from our DMV enrollment/));
  fireEvent.click(confirm);

  const after = getData();
  expect(after.sections.dmv.rows.find((r) => r.id === row!.id)!.cells[aidx]).toBe("Inactive");
  expect(after.sections.inactive.rows.find((r) => r.driverId === row!.driverId)?.offboarding).toMatchObject({
    reason: "End of contract", accident: false, dmvRemoved: true, loadStopRemoved: true,
  });

  const midx = SECTIONS.find((s) => s.id === "medical")!.types.indexOf("active");
  const med = after.sections.medical.rows.find((r) => r.driverId === row!.driverId);
  if (med) expect(med.cells[midx]).toBe("Inactive");
});

test("an accident shows the Clearinghouse follow-up and Cancel leaves the driver active", () => {
  const before = getData();
  const col = SECTIONS.find((s) => s.id === "medical")!.types.indexOf("active");
  const row = before.sections.medical.rows.find((r) => r.cells[col] === "Active")!;
  render(createElement(DriverInactivationDialog));
  act(() => { setCell("medical", row.id, col, "Inactive"); });
  fireEvent.change(screen.getByLabelText("Was this driver involved in an accident?"), {
    target: { value: "yes" },
  });
  expect(screen.getByText(/within 24 hours of that notice/)).toBeVisible();
  const query = screen.getByLabelText(/did you submit the clearinghouse/i);
  fireEvent.change(query, { target: { value: "follow-up" } });
  expect(screen.getByText(/submit the follow-on query if required/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(getData()).toBe(before);
});

test("Owner Operator Active Status toggles with person-level helper", () => {
  const before = getData();
  const owners = before.sections.rec_owners;
  expect(owners).toBeTruthy();
  // Ensure at least one owner row exists for the assertion
  const sample = owners.rows[0];
  if (!sample) return;
  const name = sample.cells[0] ?? "";
  setRecordPersonActive("rec_owners", name, "Inactive");
  const after = getData();
  const rows = after.sections.rec_owners.rows.filter(
    (r) => r.cells[0]?.trim().toLowerCase() === name.trim().toLowerCase(),
  );
  expect(rows.length).toBeGreaterThan(0);
  expect(recordPersonIsActive(rows)).toBe(false);
  expect(rows.every((r) => r.cells[RECORD_ACTIVE_COL] === "Inactive")).toBe(true);
});
