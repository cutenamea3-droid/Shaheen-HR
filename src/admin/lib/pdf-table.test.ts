import { describe, expect, it } from "vitest";
import { jsPDF } from "jspdf";
import {
  ADMIN_PDF_CELL_SAFETY_PT,
  measureWrappedText,
  paginateAtomicRows,
  raiseMinCellHeight,
  withAdminPdfTableDefaults,
} from "./pdf-table";

describe("pdf-table wrap helpers", () => {
  it("measures multi-line wrap height without truncating", () => {
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const long =
      "Employee was Informed to Tariq Sir About Late and also reminded about over break policy for the second time this week with follow-up notes from HR.";
    const narrow = measureWrappedText(doc, long, { fontSize: 9, maxWidth: 90, padY: 6 });
    const wide = measureWrappedText(doc, long, { fontSize: 9, maxWidth: 400, padY: 6 });
    expect(narrow.lineCount).toBeGreaterThan(wide.lineCount);
    expect(narrow.height).toBeGreaterThan(wide.height);
    expect(narrow.lines.join(" ")).toContain("Employee was Informed");
    expect(narrow.lines.join(" ")).toContain("follow-up notes from HR");
    // Never ellipsize — full source words survive across wrapped lines.
    expect(narrow.lines.join("")).not.toContain("…");
    expect(narrow.lines.join("")).not.toContain("...");
  });

  it("preserves intentional newlines and grows with safety padding", () => {
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const one = "Line 1 only";
    const ten = Array.from({ length: 10 }, (_, i) => `Line ${i + 1}: HR follow-up note`).join("\n");
    const h1 = measureWrappedText(doc, one, { fontSize: 9, maxWidth: 160, padY: 4, safety: ADMIN_PDF_CELL_SAFETY_PT });
    const h10 = measureWrappedText(doc, ten, { fontSize: 9, maxWidth: 160, padY: 4, safety: ADMIN_PDF_CELL_SAFETY_PT });
    expect(h10.lineCount).toBeGreaterThanOrEqual(10);
    expect(h10.height).toBeGreaterThan(h1.height * 4);
    expect(h10.lines.join("\n")).toContain("Line 10");
  });

  it("forces linebreak + everyPage headers + atomic rowPageBreak in shared defaults", () => {
    const opts = withAdminPdfTableDefaults({
      styles: { overflow: "ellipsize", fontSize: 8 },
    });
    expect(opts.styles?.overflow).toBe("linebreak");
    expect(opts.showHead).toBe("everyPage");
    expect(opts.rowPageBreak).toBe("avoid");
  });

  it("raiseMinCellHeight never shrinks an existing floor", () => {
    const hook = {
      cell: { styles: { minCellHeight: 40 } },
    } as unknown as Parameters<typeof raiseMinCellHeight>[0];
    raiseMinCellHeight(hook, 28);
    expect(hook.cell.styles.minCellHeight).toBe(40);
    raiseMinCellHeight(hook, 55);
    expect(hook.cell.styles.minCellHeight).toBe(55);
  });
});

describe("paginateAtomicRows", () => {
  it("keeps the last row on page 1 when it fits", () => {
    const chunks = paginateAtomicRows({
      rowHeights: [40, 40, 40, 40],
      firstPageCapacity: 200,
      nextPageCapacity: 400,
      headHeight: 26,
    });
    expect(chunks).toEqual([{ start: 0, end: 4 }]);
  });

  it("moves a whole trailing row to the next page instead of splitting it", () => {
    const chunks = paginateAtomicRows({
      rowHeights: [40, 40, 40, 40, 40],
      firstPageCapacity: 200,
      nextPageCapacity: 400,
      headHeight: 26,
    });
    expect(chunks).toEqual([
      { start: 0, end: 4 },
      { start: 4, end: 5 },
    ]);
  });

  it("never splits a single tall row across page chunks", () => {
    const chunks = paginateAtomicRows({
      rowHeights: [30, 500, 30],
      firstPageCapacity: 200,
      nextPageCapacity: 450,
      headHeight: 20,
    });
    expect(chunks).toEqual([
      { start: 0, end: 1 },
      { start: 1, end: 2 },
      { start: 2, end: 3 },
    ]);
  });
});
