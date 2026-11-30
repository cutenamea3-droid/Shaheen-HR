import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Guard: Admin shell Backup/Restore must stay readable on card chrome.
 * Regression class = Compliance DR toolbar (#75): sidebar-foreground on white → invisible.
 */
describe("admin backup toolbar visibility", () => {
  const settingsSrc = readFileSync(
    join(process.cwd(), "src/admin/components/hr/Settings.tsx"),
    "utf8",
  );
  const adminSrc = readFileSync(join(process.cwd(), "src/admin/AdminApp.tsx"), "utf8");

  it("BackupButtons do not use sidebar-foreground / sidebar-accent wash", () => {
    const fnStart = settingsSrc.indexOf("export function BackupButtons");
    expect(fnStart).toBeGreaterThan(-1);
    const slice = settingsSrc.slice(fnStart, fnStart + 1800);
    expect(slice).toContain("data-testid=\"admin-backup-toolbar\"");
    expect(slice).not.toMatch(/text-sidebar-foreground/);
    expect(slice).not.toMatch(/hover:bg-sidebar-accent/);
    expect(slice).toMatch(/text-foreground/);
    expect(slice).toMatch(/bg-card/);
  });

  it("conflict chooser Download backup stays high-contrast and not disabled by default", () => {
    expect(adminSrc).toContain("data-testid=\"admin-conflict-download-backup\"");
    expect(adminSrc).toContain("data-testid=\"admin-conflict-use-cloud\"");
    expect(adminSrc).toContain("data-testid=\"admin-conflict-keep-browser\"");
    const dl = adminSrc.indexOf("data-testid=\"admin-conflict-download-backup\"");
    const around = adminSrc.slice(dl - 200, dl + 250);
    expect(around).not.toMatch(/disabled=\{true\}/);
    expect(around).toMatch(/text-foreground|bg-card/);
  });
});
