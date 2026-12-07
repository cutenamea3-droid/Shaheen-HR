import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { previousIsoDay, shiftIsoDay, shiftYearMonth, todayIsoLocal } from "./admin-date-nav";

describe("admin-date-nav", () => {
  it("shifts ISO days in local calendar space", () => {
    expect(shiftIsoDay("2026-11-03", -1)).toBe("2026-11-02");
    expect(shiftIsoDay("2026-03-01", -1)).toBe("2026-02-28");
    expect(previousIsoDay("2026-01-01")).toBe("2025-12-31");
  });

  it("shifts year-month for salary navigation", () => {
    expect(shiftYearMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftYearMonth("2026-11", 1)).toBe("2026-12");
  });

  it("todayIsoLocal is YYYY-MM-DD", () => {
    expect(todayIsoLocal()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("Admin calendar icon rendering", () => {
  const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");

  it("adds a built-in visible calendar icon to every HR date, month and datetime field", () => {
    expect(css).toContain('.admin-theme input:is([type="date"], [type="month"], [type="datetime-local"])');
    expect(css).toMatch(/background-image:\\s*url\\("data:image\\/svg\\+xml,/);
    expect(css).toContain("background-position: right 0.85rem center");
    expect(css).toContain("padding-inline-end: 2.5rem");
    expect(css).toContain('.dark .admin-theme input:is([type="date"], [type="month"], [type="datetime-local"])');
  });

  it("keeps native picker indicators clickable and avoids duplicate Firefox glyphs", () => {
    expect(css).toContain("::-webkit-calendar-picker-indicator");
    expect(css).toMatch(/::-webkit-calendar-picker-indicator\\s*\\{[^}]*display:\\s*block;/);
    expect(css).toMatch(/::-webkit-calendar-picker-indicator\\s*\\{[^}]*cursor:\\s*pointer;/);
    expect(css).not.toMatch(/::-webkit-calendar-picker-indicator\\s*\\{[^}]*pointer-events:\\s*none;/);
    expect(css).toContain("@supports (-moz-appearance: none)");
  });

  it("does not replace the actual date inputs or their change-handling code", () => {
    const attendance = readFileSync(resolve(process.cwd(), "src/admin/components/hr/Attendance.tsx"), "utf8");
    expect(attendance.match(/type="date"/g)?.length).toBeGreaterThanOrEqual(3);
    expect(attendance).toContain('aria-label="Attendance date"');
    expect(attendance).toContain('setDate(e.target.value)');
  });
});
