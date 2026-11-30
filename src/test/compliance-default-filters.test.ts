import { beforeEach, describe, expect, it } from "vitest";
import {
  COMPLIANCE_DEFAULT_EMPLOYMENT,
  COMPLIANCE_DEFAULT_ISSUES,
  clearComplianceDefaultFilterOverrides,
  defaultAlertsOnly,
  defaultDataTableEmployment,
  omitComplianceDefaultFilterFields,
} from "@/lib/compliance-default-filters";
import {
  loadDashboardPrefs,
  loadDataTablePrefs,
  loadDriverCardsPrefs,
  resetComplianceDefaultFilterStorage,
  saveDashboardPrefs,
  saveDataTablePrefs,
  saveDriverCardsPrefs,
} from "@/lib/uiprefs";

describe("compliance universal default filters", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("canonical defaults are Active + Show All", () => {
    expect(COMPLIANCE_DEFAULT_EMPLOYMENT).toBe("active");
    expect(COMPLIANCE_DEFAULT_ISSUES).toBe("show_all");
    expect(defaultAlertsOnly()).toBe(false);
  });

  it("section tables default Active except Inactive Drivers", () => {
    expect(defaultDataTableEmployment("dmv")).toBe("active");
    expect(defaultDataTableEmployment("medical")).toBe("active");
    expect(defaultDataTableEmployment("queries")).toBe("active");
    expect(defaultDataTableEmployment("ssccdl")).toBe("active");
    expect(defaultDataTableEmployment("docs")).toBe("active");
    expect(defaultDataTableEmployment("info")).toBe("active");
    expect(defaultDataTableEmployment("inactive")).toBe("inactive");
  });

  it("omit strips employment/issues keys without touching other prefs", () => {
    expect(
      omitComplianceDefaultFilterFields({
        listScope: "company",
        statusFilter: "inactive",
        filter: "all",
        af: "all",
        exp: "d30",
      }),
    ).toEqual({ listScope: "company", exp: "d30" });
  });

  it("loaders ignore stale Employment / Issues overrides in localStorage", () => {
    localStorage.setItem(
      "shaheen-ui-pref-driver-cards",
      JSON.stringify({ statusFilter: "inactive", listScope: "new", exp: "expired" }),
    );
    localStorage.setItem(
      "shaheen-ui-pref-table-dmv",
      JSON.stringify({ filter: "all", listScope: "owner_operator" }),
    );
    localStorage.setItem(
      "shaheen-ui-pref-dashboard",
      JSON.stringify({ af: "all", cat: "expired", exp: "d15" }),
    );
    localStorage.setItem("shaheen-issues-only-dmv", "1");

    expect(loadDriverCardsPrefs()).toEqual({ listScope: "new", exp: "expired" });
    expect(loadDataTablePrefs("dmv")).toEqual({ listScope: "owner_operator" });
    expect(loadDashboardPrefs()).toEqual({ cat: "expired", exp: "d15" });
    expect(loadDriverCardsPrefs().statusFilter).toBeUndefined();
    expect(loadDataTablePrefs("dmv").filter).toBeUndefined();
    expect(loadDashboardPrefs().af).toBeUndefined();
  });

  it("savers refuse to persist Employment / Issues fields", () => {
    saveDriverCardsPrefs({
      statusFilter: "inactive",
      listScope: "company",
      exp: "all",
    });
    saveDataTablePrefs("medical", { filter: "all", listScope: "company" });
    saveDashboardPrefs({ af: "inactive", cat: "all" });

    expect(JSON.parse(localStorage.getItem("shaheen-ui-pref-driver-cards")!)).toEqual({
      listScope: "company",
      exp: "all",
    });
    expect(JSON.parse(localStorage.getItem("shaheen-ui-pref-table-medical")!)).toEqual({
      listScope: "company",
    });
    expect(JSON.parse(localStorage.getItem("shaheen-ui-pref-dashboard")!)).toEqual({
      cat: "all",
    });
  });

  it("clearComplianceDefaultFilterOverrides removes issues-only keys and strips fields", () => {
    localStorage.setItem(
      "shaheen-ui-pref-driver-cards",
      JSON.stringify({ statusFilter: "leave", listScope: "company" }),
    );
    localStorage.setItem(
      "shaheen-ui-pref-table-queries",
      JSON.stringify({ filter: "inactive", listScope: "company" }),
    );
    localStorage.setItem("shaheen-ui-pref-dashboard", JSON.stringify({ af: "all", exp: "all" }));
    localStorage.setItem("shaheen-issues-only-queries", "1");
    localStorage.setItem("shaheen-issues-only-docs", "1");
    sessionStorage.setItem("shaheen-issues-only-dmv", "1");

    clearComplianceDefaultFilterOverrides();

    expect(JSON.parse(localStorage.getItem("shaheen-ui-pref-driver-cards")!)).toEqual({
      listScope: "company",
    });
    expect(JSON.parse(localStorage.getItem("shaheen-ui-pref-table-queries")!)).toEqual({
      listScope: "company",
    });
    expect(JSON.parse(localStorage.getItem("shaheen-ui-pref-dashboard")!)).toEqual({
      exp: "all",
    });
    expect(localStorage.getItem("shaheen-issues-only-queries")).toBeNull();
    expect(localStorage.getItem("shaheen-issues-only-docs")).toBeNull();
    expect(sessionStorage.getItem("shaheen-issues-only-dmv")).toBeNull();
  });

  it("resetComplianceDefaultFilterStorage is the public entry used by surfaces", () => {
    localStorage.setItem("shaheen-issues-only-ssccdl", "1");
    resetComplianceDefaultFilterStorage();
    expect(localStorage.getItem("shaheen-issues-only-ssccdl")).toBeNull();
  });
});
