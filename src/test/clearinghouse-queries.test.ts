/**
 * Clearinghouse Query Management — owner tests A–H.
 * Code-only jsonb model; never invents dates from placeholders; preserves cells/plans.
 */
import { describe, expect, test } from "vitest";
import {
  analyzeRow,
  isOldExpiry,
  suggestApplyPlan,
} from "@/lib/alerts";
import {
  activeClearinghousePath,
  activePathLabel,
  annualQueryTypeOf,
  applyAnnualQueryType,
  applyArchiveCurrentQueries,
  applyReturningDriverPeriod,
  authoritativeAnnualExpiry,
  isNewDriverQueryPlaceholder,
  isOldQueryPlaceholder,
  isQueryDatePlaceholder,
  matchesClearinghouseQueryFilter,
  primarySecondarySummary,
  queriesPreservationSnapshot,
  queryHistoryOf,
  QUERIES_COLS,
  rowMissingRequiredQuery,
} from "@/lib/clearinghouse-queries";
import { buildFuturePlanSuggestion, planRuleFor } from "@/lib/plan-dates";
import { buildComplianceHistory } from "@/lib/compliance-history";
import {
  buildSeed,
  SECTIONS,
  type AppData,
  type Row,
} from "@/lib/sections";

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

function queriesRow(data: AppData, over: Partial<Row> & { cells: string[] }): Row {
  return {
    id: over.id ?? "q_test",
    driverId: over.driverId ?? "d_test",
    cells: over.cells,
    ...(over.annualQueryType !== undefined
      ? { annualQueryType: over.annualQueryType }
      : {}),
    ...(over.clearinghouseQueries ? { clearinghouseQueries: over.clearinghouseQueries } : {}),
    ...(over.employmentPeriods ? { employmentPeriods: over.employmentPeriods } : {}),
  };
}

function putQueriesRow(data: AppData, row: Row): AppData {
  return {
    ...data,
    sections: {
      ...data.sections,
      queries: {
        ...data.sections.queries,
        rows: [row, ...data.sections.queries.rows.filter((r) => r.id !== row.id)],
      },
    },
  };
}

const Q_HEADERS = [
  "Driver Name",
  "Annual",
  "Ann Exp",
  "Pre",
  "Pre Exp",
  "Notes",
  "Annual Query Future Plan",
  "Pre-Employment Future Plan",
  "Status",
  "Temporary Note",
];

describe("placeholders", () => {
  test("New driver / Old are placeholders; ISO dates are not", () => {
    expect(isQueryDatePlaceholder("New driver")).toBe(true);
    expect(isQueryDatePlaceholder("New Driver!")).toBe(true);
    expect(isQueryDatePlaceholder(" Old")).toBe(true);
    expect(isQueryDatePlaceholder("Old")).toBe(true);
    expect(isNewDriverQueryPlaceholder("New driver")).toBe(true);
    expect(isNewDriverQueryPlaceholder(" Old")).toBe(false);
    expect(isOldQueryPlaceholder(" Old")).toBe(true);
    expect(isOldQueryPlaceholder("New driver")).toBe(false);
    expect(isOldExpiry("New driver")).toBe(true);
    expect(isOldExpiry("2027-05-07")).toBe(false);
    expect(isQueryDatePlaceholder("2027-05-07")).toBe(false);
  });
});

describe("A — New driver: Pre-Employment Full; no Annual; no fake plan/expiry", () => {
  test("placeholder Annual does not alert or invent Future Plan; Pre-Emp Missing is required", () => {
    const def = SECTIONS.find((s) => s.id === "queries")!;
    const row = queriesRow(clone(buildSeed()), {
      cells: [
        "New Hire",
        "Missing",
        "New driver",
        "Missing",
        "",
        "",
        "MANUAL PLAN KEEP",
        "",
        "Active",
        "",
      ],
    });
    const { issues } = analyzeRow(def, Q_HEADERS, row);
    expect(issues.some((i) => /expires|expired/i.test(i.label) && i.col === 2)).toBe(false);
    expect(suggestApplyPlan("New driver")).toBeNull();

    const rule = planRuleFor("queries", 6)!;
    const sug = buildFuturePlanSuggestion(rule, row);
    expect(sug.available).toBe(false);
    expect(sug.text).toBe("No automatic suggestion available");

    expect(rowMissingRequiredQuery(row)).toBe(true);
    // Pre-Employment purpose is Full in derived history
    const hist = queryHistoryOf(row);
    const pre = hist.find((q) => q.purpose === "pre_employment" && q.lifecycle === "current");
    expect(pre?.queryType).toBe("full");
    expect(pre?.designation).toBe("primary");
    // Manual plan cell preserved
    expect(row.cells[6]).toBe("MANUAL PLAN KEEP");
  });
});

describe("B — Existing: Pre-Employment + Annual Limited; Pre-Emp in history; Annual for tracking", () => {
  test("archive keeps Pre-Employment; Annual Limited persists for annual tracking", () => {
    let data = clone(buildSeed());
    const row = queriesRow(data, {
      id: "b1",
      driverId: "d_b",
      cells: [
        "Existing",
        "Valid",
        "2027-06-01",
        "Valid",
        "2025-01-15",
        "note-b",
        "ANNUAL PLAN B",
        "PRE PLAN B",
        "Active",
        "",
      ],
    });
    data = putQueriesRow(data, row);
    data = applyAnnualQueryType(data, "b1", "limited", 1000);
    let after = data.sections.queries.rows.find((r) => r.id === "b1")!;
    expect(annualQueryTypeOf(after)).toBe("limited");
    expect(after.cells[6]).toBe("ANNUAL PLAN B");
    expect(after.cells[7]).toBe("PRE PLAN B");

    data = applyArchiveCurrentQueries(data, "b1", 2000);
    after = data.sections.queries.rows.find((r) => r.id === "b1")!;
    const hist = queryHistoryOf(after);
    expect(hist.some((q) => q.purpose === "pre_employment" && q.lifecycle === "historical")).toBe(
      true,
    );
    expect(hist.some((q) => q.purpose === "annual" && q.queryType === "limited")).toBe(true);
    // Live cells unchanged by archive
    expect(after.cells[2]).toBe("2027-06-01");
    expect(after.cells[4]).toBe("2025-01-15");
  });
});

describe("C — Annual Full selector persists + consent representation", () => {
  test("FULL toggle persists; consent is representation only", () => {
    let data = clone(buildSeed());
    const row = queriesRow(data, {
      id: "c1",
      cells: [
        "Full Guy",
        "Valid",
        "2027-08-01",
        "Valid",
        "2026-01-01",
        "",
        "KEEP PLAN C",
        "",
        "Active",
        "",
      ],
    });
    data = putQueriesRow(data, row);
    data = applyAnnualQueryType(data, "c1", "full", 3000);
    const after = data.sections.queries.rows.find((r) => r.id === "c1")!;
    expect(annualQueryTypeOf(after)).toBe("full");
    expect(after.cells[6]).toBe("KEEP PLAN C");
    const ann = queryHistoryOf(after).find(
      (q) => q.slot === "annual" && q.lifecycle === "current",
    );
    expect(ann?.consent).toBe("full_electronic");
    expect(ann?.reviewReason || "").toMatch(/not FMCSA claim/i);
  });
});

describe("Reset — clear Annual Limited/Full to unset", () => {
  test("null clears type, marks Needs Review, preserves plans", () => {
    let data = clone(buildSeed());
    const row = queriesRow(data, {
      id: "reset1",
      annualQueryType: "limited",
      cells: [
        "Reset Guy",
        "Valid",
        "2027-08-01",
        "Valid",
        " Old",
        "",
        "KEEP PLAN RESET",
        "PRE KEEP",
        "Active",
        "",
      ],
    });
    data = putQueriesRow(data, row);
    data = applyAnnualQueryType(data, "reset1", null, 3100);
    const after = data.sections.queries.rows.find((r) => r.id === "reset1")!;
    expect(annualQueryTypeOf(after)).toBeNull();
    expect(after.cells[6]).toBe("KEEP PLAN RESET");
    expect(after.cells[7]).toBe("PRE KEEP");
    const ann = queryHistoryOf(after).find(
      (q) => q.slot === "annual" && q.lifecycle === "current",
    );
    expect(ann?.queryType).toBeNull();
    expect(ann?.needsReview).toBe(true);
    expect(ann?.consent).toBe("unknown");
    expect(ann?.reviewReason || "").toMatch(/cleared/i);
  });
});

describe("D — Returning: new Pre-Employment primary; old Annual preserved; same driver", () => {
  test("return period archives prior; no profile delete/merge", () => {
    let data = clone(buildSeed());
    const row = queriesRow(data, {
      id: "d1",
      driverId: "d_return",
      annualQueryType: "limited",
      cells: [
        "Returner",
        "Valid",
        "2026-12-01",
        "Valid",
        "2025-06-01",
        "keep-notes",
        "OLD ANNUAL PLAN",
        "OLD PRE PLAN",
        "Active",
        "temp",
      ],
    });
    data = putQueriesRow(data, row);
    const beforeSnap = queriesPreservationSnapshot(row);
    data = applyReturningDriverPeriod(data, "d1", { newPeriodLabel: "Return 2026" }, 4000);
    const after = data.sections.queries.rows.find((r) => r.id === "d1")!;
    expect(after.driverId).toBe("d_return");
    expect(after.cells[QUERIES_COLS.annualExpiry]).toBe("New driver");
    expect(after.cells[QUERIES_COLS.preEmpStatus]).toBe("Missing");
    expect(after.cells[QUERIES_COLS.notes]).toBe("keep-notes");
    expect(after.cells[QUERIES_COLS.tempNote]).toBe("temp");
    const hist = after.clearinghouseQueries ?? [];
    expect(hist.some((q) => (q.futurePlan ?? "") === "OLD ANNUAL PLAN")).toBe(true);
    expect(hist.some((q) => (q.futurePlan ?? "") === "OLD PRE PLAN")).toBe(true);
    expect(hist.some((q) => q.lifecycle === "historical" && q.purpose === "annual")).toBe(true);
    const pre = queryHistoryOf(after).find(
      (q) => q.purpose === "pre_employment" && q.lifecycle === "current",
    );
    expect(pre?.designation).toBe("primary");
    expect(pre?.queryType).toBe("full");
    expect(primarySecondarySummary(after)).toMatch(/PRIMARY PRE-EMPLOYMENT FULL/i);
    // One row still — no duplicate profile
    expect(data.sections.queries.rows.filter((r) => r.driverId === "d_return").length).toBe(1);
    expect(beforeSnap.planAnnual).toBe("OLD ANNUAL PLAN");
  });
});

describe("E — Old placeholder unchanged; no fake date/plan", () => {
  test("Old text stays; no alerts; no auto plan; no auto-archive", () => {
    const def = SECTIONS.find((s) => s.id === "queries")!;
    const row = queriesRow(clone(buildSeed()), {
      cells: [
        "Old Place",
        "Valid",
        "2099-01-01",
        "Valid",
        " Old",
        "",
        "SAVED PLAN",
        "PRE SAVED",
        "Active",
        "",
      ],
    });
    const { issues } = analyzeRow(def, Q_HEADERS, row);
    expect(issues.some((i) => i.col === 4)).toBe(false);
    const rule = planRuleFor("queries", 7)!;
    const sug = buildFuturePlanSuggestion(rule, row);
    expect(sug.text).toBe("No automatic suggestion available");
    expect(row.cells[4]).toBe(" Old");
    expect(row.clearinghouseQueries ?? []).toHaveLength(0); // no auto-archive from "Old"
    expect(row.cells[6]).toBe("SAVED PLAN");
    expect(activeClearinghousePath(row)).toBe("annual");
    expect(primarySecondarySummary(row)).toMatch(/PRIMARY ANNUAL/i);
    expect(primarySecondarySummary(row)).toMatch(/SECONDARY PRE-EMPLOYMENT/i);
    expect(activePathLabel(row)).toMatch(/Annual/i);
  });
});

describe("F — Multiple records separate; no merge; no duplicate Annual alerts; attachments kept", () => {
  test("history entries stay separate; one authoritative annual expiry", () => {
    let data = clone(buildSeed());
    const row = queriesRow(data, {
      id: "f1",
      cells: [
        "Multi",
        "Valid",
        "2027-03-15",
        "Valid",
        "2026-03-15",
        "",
        "P1",
        "P2",
        "Active",
        "",
      ],
      clearinghouseQueries: [
        {
          id: "hist1",
          driverId: "d_f",
          employmentPeriodId: "p_old",
          purpose: "annual",
          queryType: "limited",
          lifecycle: "historical",
          designation: "secondary",
          expiryDate: "2026-03-15",
          futurePlan: "OLD",
          documentRef: "file://keep-me.pdf",
          createdAt: 1,
          lastUpdatedAt: 1,
        },
        {
          id: "hist2",
          driverId: "d_f",
          employmentPeriodId: "p_old",
          purpose: "pre_employment",
          queryType: "full",
          lifecycle: "historical",
          designation: "secondary",
          documentRef: "file://pre.pdf",
          createdAt: 2,
          lastUpdatedAt: 2,
        },
      ],
    });
    data = putQueriesRow(data, row);
    data = applyAnnualQueryType(data, "f1", "limited", 5000);
    const after = data.sections.queries.rows.find((r) => r.id === "f1")!;
    const hist = queryHistoryOf(after);
    expect(hist.filter((q) => q.id === "hist1" || q.id === "hist2").length).toBe(2);
    expect(hist.find((q) => q.id === "hist1")?.documentRef).toBe("file://keep-me.pdf");
    const auth = authoritativeAnnualExpiry(after);
    expect(auth?.expiry).toBe("2027-03-15");
    // Still two historical + current slots — not merged into one
    expect(hist.length).toBeGreaterThanOrEqual(3);
  });
});

describe("G — Persistence shape survives clone (save/refresh stand-in)", () => {
  test("annual type + history round-trip via JSON clone", () => {
    let data = clone(buildSeed());
    const row = queriesRow(data, {
      id: "g1",
      cells: [
        "Persist",
        "Valid",
        "2027-09-01",
        "Valid",
        "2026-09-01",
        "",
        "PLAN G",
        "",
        "Active",
        "",
      ],
    });
    data = putQueriesRow(data, row);
    data = applyAnnualQueryType(data, "g1", "full", 6000);
    const saved = clone(data);
    const after = saved.sections.queries.rows.find((r) => r.id === "g1")!;
    expect(annualQueryTypeOf(after)).toBe("full");
    expect(after.cells[6]).toBe("PLAN G");
    const events = buildComplianceHistory(saved, {
      driverId: after.driverId,
      limit: 200,
    });
    expect(events.some((e) => e.source === "clearinghouse_query_history")).toBe(true);
  });
});

describe("H — Record counts / plans / history unchanged unless intentional", () => {
  test("type toggle does not change cell fingerprint or plan text", () => {
    let data = clone(buildSeed());
    const row = queriesRow(data, {
      id: "h1",
      cells: [
        "Counts",
        "Valid",
        "2027-11-01",
        "Valid",
        "2026-11-01",
        "n",
        "PLAN H ANNUAL",
        "PLAN H PRE",
        "Active",
        "t",
      ],
    });
    data = putQueriesRow(data, row);
    const before = queriesPreservationSnapshot(
      data.sections.queries.rows.find((r) => r.id === "h1")!,
    );
    data = applyAnnualQueryType(data, "h1", "limited", 7000);
    const after = queriesPreservationSnapshot(
      data.sections.queries.rows.find((r) => r.id === "h1")!,
    );
    expect(after.cellFingerprint).toBe(before.cellFingerprint);
    expect(after.planAnnual).toBe("PLAN H ANNUAL");
    expect(after.planPreEmp).toBe("PLAN H PRE");
    expect(after.annualType).toBe("limited");
  });
});

describe("filters + defaults helpers", () => {
  test("Clearinghouse filters match derived state", () => {
    const row = queriesRow(clone(buildSeed()), {
      annualQueryType: "limited",
      cells: [
        "Filter",
        "Valid",
        "2027-04-01",
        "Missing",
        "",
        "",
        "",
        "",
        "Active",
        "",
      ],
    });
    expect(matchesClearinghouseQueryFilter(row, "all")).toBe(true);
    expect(matchesClearinghouseQueryFilter(row, "annual_limited")).toBe(true);
    expect(matchesClearinghouseQueryFilter(row, "annual_full")).toBe(false);
    expect(matchesClearinghouseQueryFilter(row, "missing_required")).toBe(true);
    expect(matchesClearinghouseQueryFilter(row, "pre_employment")).toBe(true);
  });
});


describe("New / Old active Clearinghouse path", () => {
  test("New driver Annual placeholder → Pre-Employment active", () => {
    const row = queriesRow(clone(buildSeed()), {
      cells: [
        "Newbie",
        "Missing",
        "New driver",
        "Missing",
        "",
        "",
        "",
        "",
        "Active",
        "",
      ],
    });
    expect(activeClearinghousePath(row)).toBe("pre_employment");
    const hist = queryHistoryOf(row);
    expect(hist.find((q) => q.purpose === "pre_employment")?.designation).toBe("primary");
    expect(hist.find((q) => q.purpose === "annual")?.designation).toBe("secondary");
    expect(activePathLabel(row)).toMatch(/Pre-Employment/i);
  });

  test("Expired Pre-Employment ISO date → Annual active", () => {
    const row = queriesRow(clone(buildSeed()), {
      cells: [
        "Expired Pre",
        "Valid",
        "2027-06-01",
        "Valid",
        "2020-01-01",
        "",
        "ANN PLAN",
        "PRE PLAN",
        "Active",
        "",
      ],
      annualQueryType: "limited",
    });
    expect(activeClearinghousePath(row, Date.parse("2026-12-02T12:00:00Z"))).toBe("annual");
    expect(primarySecondarySummary(row)).toMatch(/PRIMARY ANNUAL LIMITED/i);
  });
});
