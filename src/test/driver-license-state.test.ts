import { beforeEach, describe, expect, it } from "vitest";
import { dmvDaysForRow } from "@/lib/alerts";
import { reconcileDriverLicenseStates } from "@/lib/driver-license-state-sync";
import { driverContact } from "@/lib/driver-selectors";
import { buildSeed, type Row } from "@/lib/sections";
import { addDriver, addRowForDriver, getData, getDirtySectionIdsForTests, importBackup, setCell } from "@/lib/store";

function driverRow(section: string, cells: string[]): Row {
  return { id: section, driverId: "test-driver", cells };
}

function fixture(dmvState: string, infoState: string, cdl: string) {
  const data = buildSeed();
  for (const section of Object.values(data.sections)) section.rows = [];
  data.sections.dmv!.rows = [driverRow("dmv", ["Fixture Driver", cdl, "Valid", "", "", "Keep note", "Active", "Keep plan", dmvState])];
  data.sections.info!.rows = [driverRow("info", ["Fixture Driver", "Keep phone", "", infoState])];
  data.sections.ssccdl!.rows = [driverRow("ssccdl", ["Fixture Driver", cdl])];
  data.sections.inactive!.rows = [driverRow("inactive", ["Fixture Driver", cdl, "", "Active", ""])];
  return data;
}

function currentStates() {
  const { dmv, info, inactive } = getData().sections;
  return [dmv!.rows[0]!.cells[8], info!.rows[0]!.cells[3], inactive!.rows[0]!.cells[4]];
}

beforeEach(() => {
  importBackup(JSON.stringify(fixture("CA", "NV", "1234567890")));
});

describe("Driver license issuing state", () => {
  it("repairs the out-of-state mismatch and preserves the other cells", () => {
    expect(currentStates()).toEqual(["NV", "NV", "NV"]);
    expect(driverContact(getData(), "test-driver").state).toBe("NV");
    expect(dmvDaysForRow(getData().sections.dmv!.rows[0]!)).toBe(20);
    expect(getData().sections.dmv!.rows[0]!.cells).toMatchObject({ 5: "Keep note", 7: "Keep plan" });
    expect(reconcileDriverLicenseStates(getData()).changed).toEqual([]);
  });

  it("edits the same driver's state from any existing state field and queues all three sections", () => {
    setCell("info", "info", 3, "Nevada");
    setCell("dmv", "dmv", 8, " az ");
    expect(currentStates()).toEqual(["AZ", "AZ", "AZ"]);
    setCell("inactive", "inactive", 4, "tx");
    expect(currentStates()).toEqual(["TX", "TX", "TX"]);
    expect(getDirtySectionIdsForTests()).toEqual(expect.arrayContaining(["dmv", "info", "inactive"]));
    setCell("info", "info", 3, "CA");
    expect(currentStates()).toEqual(["TX", "TX", "TX"]);
  });

  it("keeps conflicting evidence for review and uses the earlier DMV warning until resolved", () => {
    importBackup(JSON.stringify(fixture("CA", "NV", "A1234567")));
    expect(currentStates()).toEqual(["CA", "NV", ""]);
    expect(driverContact(getData(), "test-driver").state).toBe("State needs review");
    expect(getData().sections.info!.rows[0]!.licenseStateNeedsReview).toBe(true);
    expect(dmvDaysForRow(getData().sections.dmv!.rows[0]!)).toBe(20);
    setCell("dmv", "dmv", 8, "CA");
    expect(currentStates()).toEqual(["CA", "CA", "CA"]);
    expect(getData().sections.info!.rows[0]!.licenseStateNeedsReview).toBeUndefined();
    expect(dmvDaysForRow(getData().sections.dmv!.rows[0]!)).toBe(10);
  });

  it("flags unsupported CA entries without inventing another state", () => {
    const { data } = reconcileDriverLicenseStates(fixture("CA", "", "1234567890"));
    expect(data.sections.dmv!.rows[0]!.cells[8]).toBe("CA");
    expect(data.sections.info!.rows[0]!.licenseStateNeedsReview).toBe(true);
    expect(reconcileDriverLicenseStates(data).changed).toEqual([]);
  });

  it("inherits the existing state when a section row is added later", () => {
    const data = fixture("nv", "", "1234567890");
    data.sections.info!.rows = [];
    importBackup(JSON.stringify(data));
    expect(addRowForDriver("info", "test-driver", "Fixture Driver")).toBe(true);
    expect(currentStates()).toEqual(["NV", "NV", "NV"]);
  });

  it("blocks a blank state, a CA mismatch and an unconfirmed CA, then saves a confirmed CA", () => {
    const rows = { dmv: ["New Fixture", "B1234567"], info: ["New Fixture", "", ""] };
    expect(addDriver(rows, { licenseState: "" }).ok).toBe(false);
    expect(addDriver({ ...rows, dmv: ["New Fixture", "9292929292"] }, {
      licenseState: "CA", californiaConfirmed: true,
    }).ok).toBe(false);
    expect(addDriver(rows, { licenseState: "CA" }).ok).toBe(false);
    const result = addDriver(rows, { licenseState: "CA", californiaConfirmed: true });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(driverContact(getData(), result.driverId).state).toBe("CA");
    const saved = getData().sections.dmv!.rows.find((row) => row.driverId === result.driverId)!;
    expect(saved.cells[8]).toBe("CA");
    setCell("dmv", saved.id, 1, "9292929292");
    expect(getData().sections.dmv!.rows.find((row) => row.id === saved.id)?.cells[1]).toBe("B1234567");
  });
});
