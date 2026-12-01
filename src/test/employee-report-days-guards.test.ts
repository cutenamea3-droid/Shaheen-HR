import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("employee report days guards", () => {
  it("source coerces emp.days and model.employees with Array.isArray", () => {
    const src = readFileSync(resolve(process.cwd(), "src/admin/lib/employee-report-pdf.ts"), "utf8");
    expect(src).toMatch(/Array\.isArray\(emp\.days\)/);
    expect(src).toMatch(/Array\.isArray\(model\.employees\)/);
    expect(src).toMatch(/Array\.isArray\(data\.employees\)/);
    // Full notes wrap via shared PDF table defaults — never truncate with .slice.
    expect(src).toMatch(/asText\(d\.rec\.note\)/);
    expect(src).not.toMatch(/asText\(d\.rec\.note\)\.slice\(/);
    expect(src).not.toMatch(/recNote\.slice\(/);
    expect(src).not.toMatch(/perfNote\.slice\(/);
    expect(src).toMatch(/withAdminPdfTableDefaults/);
    expect(src).toMatch(/overflow:\s*["']linebreak["']/);
  });
});
