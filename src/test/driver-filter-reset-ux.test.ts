import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  COMPLIANCE_DEFAULT_EMPLOYMENT,
  COMPLIANCE_DEFAULT_ISSUES,
  defaultAlertsOnly,
  defaultDataTableEmployment,
} from "@/lib/compliance-default-filters";

const root = join(process.cwd(), "src/components/tracker");

function src(name: string) {
  return readFileSync(join(root, name), "utf8");
}

describe("Driver filter-reset + expired jump UX", () => {
  test("universal defaults stay Active + Show All", () => {
    expect(COMPLIANCE_DEFAULT_EMPLOYMENT).toBe("active");
    expect(COMPLIANCE_DEFAULT_ISSUES).toBe("show_all");
    expect(defaultAlertsOnly()).toBe(false);
    expect(defaultDataTableEmployment("dmv")).toBe("active");
    expect(defaultDataTableEmployment("queries")).toBe("active");
    expect(defaultDataTableEmployment("inactive")).toBe("inactive");
  });

  test("Dashboard / DriverCards / DataTable / Today expose reset + expired jump", () => {
    const dash = src("Dashboard.tsx");
    const cards = src("DriverCards.tsx");
    const table = src("DataTable.tsx");
    const today = src("AlertsWorkCenter.tsx");
    const cells = src("cells.tsx");

    for (const s of [dash, cards, table, today]) {
      expect(s).toMatch(/data-reset-filters/);
      expect(s).toMatch(/resetFilters/);
    }
    expect(dash).toMatch(/data-jump-expired/);
    expect(cards).toMatch(/data-jump-expired/);
    expect(cards).toMatch(/syncDriversSearch/);
    expect(today).toMatch(/data-quick-filter/);
    expect(today).toMatch(/data-jump-expired/);
    // Expired tile must use danger, not warn.
    expect(dash).toMatch(/label="Already expired"[\s\S]*?tone="bg-danger"/);
    expect(cells).toMatch(/dateUrgencyCaption/);
    expect(cells).toMatch(/data-date-urgency/);
  });
});
