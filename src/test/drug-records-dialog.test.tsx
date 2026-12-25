import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { DrugTestRecordsPage } from "@/components/tracker/driver-hr/DrugTestRecordsPage";
import {
  secureConfirmDrugPaperwork,
  secureListDrugPaperworkReviews,
} from "@/lib/driver-hr/drug-test-secure";

vi.mock("@/lib/store", () => {
  const app = { sections: {} };
  return { useData: () => app };
});
vi.mock("@/components/tracker/LockGate", () => ({
  useOptionalPortalAccount: () => ({ account: { role: "admin", email: "fixture@example.test" } }),
}));
vi.mock("@/lib/viewmode", () => ({ useViewMode: () => false }));
vi.mock("@/lib/driver-hr/roster-drivers", async (original) => ({
  ...(await original<typeof import("@/lib/driver-hr/roster-drivers")>()),
  listRosterDrivers: () => [
    { driverId: "a", name: "Driver Alpha" },
    { driverId: "b", name: "Driver Beta" },
  ],
}));
vi.mock("@/lib/driver-hr/drug-test-mode", () => ({
  canPersistDrugTests: () => true,
  driverDrugTestModeLabel: () => "Secure fixture",
  drugTestPersistBlockedReason: () => null,
  getDriverDrugTestMode: () => "secure",
}));
vi.mock("@/lib/driver-hr/drug-test-api", () => ({
  listDrugTestsForDrivers: async () => {
    const shared = {
      driverId: "a",
      testingEventId: "test",
      reason: "Pre-Employment",
      specimenId: "00123",
      collectionContext: "Example",
      notes: "",
      createdAt: 1,
      updatedAt: "1",
    };
    return {
      error: null,
      events: [
        { ...shared, id: "ccf", kind: "federal_drug", eventDate: "2026-02-14" },
        { ...shared, id: "mro", kind: "medical_review", eventDate: "2026-02-12" },
      ],
    };
  },
  subscribeDrugTestMock: () => () => {},
}));
vi.mock("@/lib/driver-hr/drug-test-secure", () => ({
  secureListDrugPaperworkReviews: vi.fn(),
  secureConfirmDrugPaperwork: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

test("row actions open the selected record in place and confirm only the paperwork issue", async () => {
  vi.mocked(secureListDrugPaperworkReviews).mockResolvedValue([]);
  vi.mocked(secureConfirmDrugPaperwork).mockResolvedValue({
    ccfId: "ccf",
    mroId: "mro",
    ccfVersion: "1",
    mroVersion: "1",
    reviewedAt: "2026-12-25",
  });
  render(<DrugTestRecordsPage />);
  const view = await screen.findByRole("button", { name: "View testing event" });
  const edit = screen.getByRole("button", { name: "Edit event" });
  edit.focus();
  fireEvent.click(edit);
  let dialog = within(await screen.findByRole("dialog", { name: "Edit Federal Drug (CCF)" }));
  expect(dialog.getByDisplayValue("00123")).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));

  view.focus();
  fireEvent.click(view);
  dialog = within(await screen.findByRole("dialog", { name: "Testing event · Driver Alpha" }));
  expect(dialog.getByText("2026-02-12")).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "Confirm reviewed · OK" }));
  expect(await dialog.findByText("Reviewed · OK")).toBeVisible();
  expect(secureConfirmDrugPaperwork).toHaveBeenCalledWith(
    expect.objectContaining({ id: "ccf" }),
    expect.objectContaining({ id: "mro" }),
  );

  fireEvent.click(dialog.getByRole("button", { name: "Close" }));
  expect(await screen.findByRole("button", { name: "Only Issues (0)" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Pre-employment gaps (1)" }));
  const gaps = within(await screen.findByRole("dialog", { name: "Pre-employment paperwork gaps" }));
  expect(gaps.getByText("Driver Beta")).toBeVisible();
  expect(gaps.getByText("Missing CCF and MRO")).toBeVisible();
  fireEvent.click(gaps.getByRole("button", { name: "Add MRO" }));
  const add = within(await screen.findByRole("dialog", { name: "Add drug test event" }));
  expect(add.getByDisplayValue("Driver Beta")).toBeVisible();
  expect(add.getByDisplayValue("Pre-Employment")).toBeVisible();
});
