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
    expect(css).toMatch(/background-image:\s*url\("data:image\/svg\+xml,/);
    expect(css).toContain("background-position: right 0.85rem center");
    expect(css).toContain("padding-inline-end: 2.5rem");
    expect(css).toContain('.dark .admin-theme input:is([type="date"], [type="month"], [type="datetime-local"])');
  });

  it("keeps native picker indicators clickable and avoids duplicate Firefox glyphs", () => {
    expect(css).toContain("::-webkit-calendar-picker-indicator");
    expect(css).toMatch(/::-webkit-calendar-picker-indicator\s*\{[^}]*display:\s*block;/);
    expect(css).toMatch(/::-webkit-calendar-picker-indicator\s*\{[^}]*cursor:\s*pointer;/);
    expect(css).not.toMatch(/::-webkit-calendar-picker-indicator\s*\{[^}]*pointer-events:\s*none;/);
    expect(css).toContain("@supports selector(input::-moz-focus-inner)");
  });

  it("does not replace the actual date inputs or their change-handling code", () => {
    const attendance = readFileSync(resolve(process.cwd(), "src/admin/components/hr/Attendance.tsx"), "utf8");
    expect(attendance.match(/type="date"/g)?.length).toBeGreaterThanOrEqual(3);
    expect(attendance).toContain('aria-label="Attendance date"');
    expect(attendance).toContain('setDate(e.target.value)');
  });
});

describe("HR-only accessible dark mode", () => {
  const app = readFileSync(resolve(process.cwd(), "src/admin/AdminApp.tsx"), "utf8");
  const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
  const driverTheme = readFileSync(resolve(process.cwd(), "src/lib/theme.ts"), "utf8");

  it("has a visible dark/light button with a separate persistent HR preference", () => {
    expect(app).toContain('data-testid="admin-dark-mode-toggle"');
    expect(app).toContain("aria-pressed={adminDark}");
    expect(app).toContain('adminDark ? "Light Mode" : "Dark Mode"');
    expect(app).toContain('shaheen-admin-dark-mode-v1');
    expect(app).toContain("window.localStorage.getItem(ADMIN_DARK_MODE_KEY)");
    expect(app).toContain("window.localStorage.setItem(ADMIN_DARK_MODE_KEY");
    expect(app).toContain("applyTheme(adminDark)");
    expect(driverTheme).toContain('shaheen-dark-mode');
    expect(driverTheme).not.toContain("shaheen-admin-dark-mode-v1");
  });

  it("high-contrast admin dark colors are scoped away from Driver Compliance", () => {
    expect(css).toContain(".dark .admin-theme {");
    expect(css).toContain(".dark body:has(.admin-theme)");
    expect(css).toContain("--background: #101a28");
    expect(css).toContain("--foreground: #eaf2fc");
    expect(css).toContain("--card: #1a293a");
    expect(css).toContain("--muted-foreground: #c1cedf");
    expect(css).toContain("--input: #53677e");
    expect(css).toContain("--sidebar: #101c2c");
    expect(css).toContain("--report-status-poor: #ffacaf");
    expect(css).toContain(".dark .admin-theme .admin-table thead.admin-thead-sticky th");
    expect(css).toContain(".dark .admin-theme .att-row--not-entered");
    expect(css).toContain(".dark .admin-theme .att-row--complete");
    expect(css).toContain(".dark .admin-theme .att-row--in-progress");
    expect(css).toContain(".dark .admin-theme .att-row--leave");
    expect(css).toContain(".dark .admin-theme input:is([type=\"date\"], [type=\"month\"], [type=\"datetime-local\"])");
    expect(css).toContain("@media print");
  });

  it("never updates attendance, finance or driver records when toggling appearance", () => {
    expect(app).toContain("setAdminDark((value) => !value)");
    expect(app).toMatch(/onClick=\{\(\) => setAdminDark\(\(value\) => !value\)\}/);
    expect(app).toMatch(/useEffect\(\(\) => \{\s*applyTheme\(adminDark\)/);
  });
});
