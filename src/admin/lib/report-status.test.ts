import { describe, expect, it } from "vitest";
import {
  REPORT_STATUS,
  normalizeReportTone,
  ratingToReportStatus,
  reportStatusClass,
  reportStatusInlineStyle,
  reportStatusPdfStyles,
  toneFromStatusLabel,
} from "./report-status";

describe("report-status typography", () => {
  it("uses owner brief colors", () => {
    expect(REPORT_STATUS.good.hex).toBe("#166534");
    expect(REPORT_STATUS.average.hex).toBe("#956500");
    expect(REPORT_STATUS.poor.hex).toBe("#B91C1C");
  });

  it("maps ratings to Good / Average / Poor", () => {
    expect(ratingToReportStatus("excellent")).toBe("good");
    expect(ratingToReportStatus("good")).toBe("good");
    expect(ratingToReportStatus("average")).toBe("average");
    expect(ratingToReportStatus("needs")).toBe("poor");
    expect(ratingToReportStatus("poor")).toBe("poor");
    expect(ratingToReportStatus("")).toBeUndefined();
  });

  it("legacy red maps to note (regular weight), not bold Poor", () => {
    expect(normalizeReportTone("red")).toBe("note");
    expect(reportStatusPdfStyles("red")?.fontStyle).toBe("normal");
    expect(reportStatusPdfStyles("poor")?.fontStyle).toBe("bold");
    expect(reportStatusInlineStyle("note")?.fontWeight).toBe(400);
    expect(reportStatusInlineStyle("average")?.fontWeight).toBe(700);
  });

  it("exposes CSS class helpers", () => {
    expect(reportStatusClass("good")).toContain("report-status--good");
    expect(reportStatusClass("poor")).toContain("report-status--poor");
    expect(toneFromStatusLabel("Poor")).toBe("poor");
    expect(toneFromStatusLabel("Average")).toBe("average");
  });
});
