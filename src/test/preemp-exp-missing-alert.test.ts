import { analyzeRow, isOldExpiry } from "@/lib/alerts";
import { SECTIONS } from "@/lib/sections";
import { test, expect, describe } from "vitest";

const qDef = SECTIONS.find((s) => s.id === "queries")!;
const qHeaders = [
  "Driver Name",
  "Annual Query",
  "Annual Exact Expiration",
  "Pre-Employment Query",
  "Pre-Employment Exact Expiration",
  "Notes",
  "Annual Query Future Plan",
  "Pre-Employment Future Plan",
  "Status",
  "Temporary Note",
];

function qRow(cells: string[]) {
  return { id: "t1", driverId: "d_t", cells };
}

describe("Pre-Employment Exp missing alert", () => {
  test("empty Pre-Emp Exp (Add date) without New/Old → danger missing", () => {
    // Abdul Habibi case: status Valid/anything, Exp blank, New/Old unset
    const { issues, cellTone } = analyzeRow(
      qDef,
      qHeaders,
      qRow([
        "Abdul Habibi",
        "Valid",
        "2099-01-01",
        "Valid",
        "", // empty Exp → UI "Add date"
        "",
        "",
        "",
        "Active",
        "",
      ]),
    );
    const pre = issues.find((i) => i.col === 4);
    expect(pre?.tone).toBe("danger");
    expect(pre?.label).toMatch(/Pre-Emp Query missing/i);
    expect(cellTone[4]).toBe("danger");
  });

  test("New driver / Old placeholders still suppress Pre-Emp Exp alerts", () => {
    for (const placeholder of ["New driver", "New Driver!", " Old", "OLD"]) {
      expect(isOldExpiry(placeholder)).toBe(true);
      const { issues, cellTone } = analyzeRow(
        qDef,
        qHeaders,
        qRow([
          "Driver",
          "Valid",
          "2099-01-01",
          "Valid",
          placeholder,
          "",
          "",
          "",
          "Active",
          "",
        ]),
      );
      expect(issues.some((i) => i.col === 4), placeholder).toBe(false);
      expect(cellTone[4], placeholder).toBeUndefined();
    }
  });

  test("literal Missing text on Exp still danger", () => {
    const { issues, cellTone } = analyzeRow(
      qDef,
      qHeaders,
      qRow(["D", "Valid", "2099-01-01", "Valid", "Missing", "", "", "", "Active", ""]),
    );
    expect(issues.find((i) => i.col === 4)?.tone).toBe("danger");
    expect(cellTone[4]).toBe("danger");
  });
});

describe("Audit: empty Exp / empty status alerts across dated sections", () => {
  test("Annual empty Exp without New/Old → danger", () => {
    const { issues, cellTone } = analyzeRow(
      qDef,
      qHeaders,
      qRow(["D", "Valid", "", "Valid", " Old", "", "", "", "Active", ""]),
    );
    expect(issues.find((i) => i.col === 2)?.label).toMatch(/Annual Query missing/i);
    expect(cellTone[2]).toBe("danger");
    expect(issues.some((i) => i.col === 4)).toBe(false); // Old suppresses
  });

  test("Medical / DMV / CDL empty Exp → danger", () => {
    const med = SECTIONS.find((s) => s.id === "medical")!;
    const medOut = analyzeRow(med, med.types.map((_, i) => `h${i}`), {
      id: "m1",
      driverId: "d1",
      cells: ["D", "Valid", "", "", "", "Active", "", ""],
    });
    expect(medOut.issues.find((i) => i.col === 2)?.tone).toBe("danger");
    expect(medOut.cellTone[2]).toBe("danger");

    const dmv = SECTIONS.find((s) => s.id === "dmv")!;
    const dmvOut = analyzeRow(dmv, dmv.types.map((_, i) => `h${i}`), {
      id: "d1",
      driverId: "d1",
      cells: ["D", "CA", "Valid", "", "NONE", "", "Active", "", "CA", ""],
    });
    expect(dmvOut.issues.find((i) => i.col === 3)?.tone).toBe("danger");
    expect(dmvOut.cellTone[3]).toBe("danger");

    const cdl = SECTIONS.find((s) => s.id === "ssccdl")!;
    const cdlOut = analyzeRow(cdl, cdl.types.map((_, i) => `h${i}`), {
      id: "c1",
      driverId: "d1",
      cells: ["D", "", "Valid", "", "Valid", "123", "", "", "Active", ""],
    });
    expect(cdlOut.issues.find((i) => i.col === 3)?.tone).toBe("danger");
    expect(cdlOut.cellTone[3]).toBe("danger");
  });

  test("empty status cells → danger Missing (aligned with docs empty)", () => {
    const med = SECTIONS.find((s) => s.id === "medical")!;
    const medOut = analyzeRow(med, med.types.map((_, i) => `h${i}`), {
      id: "m2",
      driverId: "d1",
      cells: ["D", "", "2099-01-01", "", "", "Active", "", ""],
    });
    expect(medOut.issues.find((i) => i.col === 1)?.label).toMatch(/Medical: Missing/i);
    expect(medOut.cellTone[1]).toBe("danger");

    const cdl = SECTIONS.find((s) => s.id === "ssccdl")!;
    const cdlOut = analyzeRow(cdl, cdl.types.map((_, i) => `h${i}`), {
      id: "c2",
      driverId: "d1",
      cells: ["D", "", "", "2099-01-01", "Valid", "123", "", "", "Active", ""],
    });
    expect(cdlOut.issues.find((i) => i.col === 2)?.label).toMatch(/CDL: Missing/i);
  });
});
