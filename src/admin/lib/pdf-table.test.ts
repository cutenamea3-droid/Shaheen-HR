import { describe, expect, it } from "vitest";
import { jsPDF } from "jspdf";
import { measureWrappedText, withAdminPdfTableDefaults } from "./pdf-table";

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

  it("forces linebreak + everyPage headers in shared defaults", () => {
    const opts = withAdminPdfTableDefaults({
      styles: { overflow: "ellipsize", fontSize: 8 },
    });
    expect(opts.styles?.overflow).toBe("linebreak");
    expect(opts.showHead).toBe("everyPage");
    expect(opts.rowPageBreak).toBe("auto");
  });
});
