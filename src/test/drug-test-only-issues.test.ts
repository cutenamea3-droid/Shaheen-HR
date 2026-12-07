/**
 * Drug Test Records — Only Issues filter (paperwork statuses only).
 * Matched ≠ Negative / clearance. No invented medical-result issues.
 */
import { describe, expect, it } from "vitest";
import {
  DRUG_PAIR_ISSUE_STATUSES,
  countDrugPairIssues,
  drugPairStatusMatchesFilter,
  filterDrugPairs,
  isDrugPairIssue,
  pairDrugTestEvents,
  type DrugPairRow,
  type DrugPairStatus,
  type DrugTestEvent,
} from "@/lib/driver-hr/drug-tests";

function ev(partial: Partial<DrugTestEvent> & Pick<DrugTestEvent, "id" | "kind">): DrugTestEvent {
  return {
    driverId: "d1",
    testingEventId: "",
    specimenId: "",
    reason: "",
    collectionContext: "",
    eventDate: "",
    notes: "",
    createdAt: 1,
    ...partial,
  };
}

function row(
  status: DrugPairStatus,
  extra: Partial<DrugPairRow> & { id?: string } = {},
): DrugPairRow {
  const base: DrugPairRow = {
    id: extra.id ?? `row_${status}_${Math.random().toString(36).slice(2, 7)}`,
    status,
    testingEventId: extra.testingEventId ?? "",
    specimenId: extra.specimenId ?? "",
    reason: extra.reason ?? "",
    collectionContext: extra.collectionContext ?? "",
    eventDate: extra.eventDate ?? "",
  };
  if (extra.federal) base.federal = extra.federal;
  if (extra.medical) base.medical = extra.medical;
  if (extra.warning) base.warning = extra.warning;
  if (extra.logicalPair != null) base.logicalPair = extra.logicalPair;
  if (extra.mroReviewDate) base.mroReviewDate = extra.mroReviewDate;
  return base;
}

describe("Drug Test Only Issues", () => {
  it("issue status set excludes matched and lists every paperwork issue", () => {
    expect(DRUG_PAIR_ISSUE_STATUSES).toEqual([
      "missing_fd",
      "missing_mr",
      "review_needed",
      "duplicate_review",
      "specimen_mismatch",
      "reason_mismatch",
      "incomplete",
    ]);
    expect(isDrugPairIssue("matched")).toBe(false);
    for (const s of DRUG_PAIR_ISSUE_STATUSES) {
      expect(isDrugPairIssue(s)).toBe(true);
    }
  });

  it("filters each issue status when onlyIssues is on; excludes matched", () => {
    const rows = DRUG_PAIR_ISSUE_STATUSES.map((s) => row(s)).concat(row("matched", { id: "ok" }));
    const issues = filterDrugPairs(rows, { onlyIssues: true });
    expect(issues).toHaveLength(DRUG_PAIR_ISSUE_STATUSES.length);
    expect(issues.every((r) => r.status !== "matched")).toBe(true);
    expect(filterDrugPairs(rows, { onlyIssues: false })).toHaveLength(rows.length);
  });

  it("countDrugPairIssues is accurate and de-dupes by id", () => {
    const rows = [
      row("matched", { id: "m" }),
      row("missing_fd", { id: "a" }),
      row("missing_mr", { id: "b" }),
      row("incomplete", { id: "c" }),
      row("incomplete", { id: "c" }), // duplicate id
    ];
    expect(countDrugPairIssues(rows)).toBe(3);
    expect(countDrugPairIssues([])).toBe(0);
  });

  it("Review Needed filter includes specimen_mismatch and reason_mismatch aliases", () => {
    const rows = [
      row("review_needed"),
      row("specimen_mismatch"),
      row("reason_mismatch"),
      row("missing_fd"),
      row("matched"),
    ];
    expect(drugPairStatusMatchesFilter("specimen_mismatch", "review_needed")).toBe(true);
    expect(drugPairStatusMatchesFilter("reason_mismatch", "review_needed")).toBe(true);
    expect(drugPairStatusMatchesFilter("missing_fd", "review_needed")).toBe(false);

    const filtered = filterDrugPairs(rows, { status: "review_needed" });
    expect(filtered.map((r) => r.status).sort()).toEqual([
      "reason_mismatch",
      "review_needed",
      "specimen_mismatch",
    ]);

    const onlyIssuesReview = filterDrugPairs(rows, {
      onlyIssues: true,
      status: "review_needed",
    });
    expect(onlyIssuesReview).toHaveLength(3);
  });

  it("combined filters: onlyIssues + driver search + reason", () => {
    type Named = DrugPairRow & { driverId: string; driverName: string };
    const rows: Named[] = [
      {
        ...row("missing_mr", { id: "1", reason: "Random", specimenId: "111" }),
        driverId: "d1",
        driverName: "Alice",
      },
      {
        ...row("matched", { id: "2", reason: "Random", specimenId: "222" }),
        driverId: "d1",
        driverName: "Alice",
      },
      {
        ...row("incomplete", { id: "3", reason: "Follow-up", specimenId: "333" }),
        driverId: "d2",
        driverName: "Bob",
      },
      {
        ...row("missing_fd", { id: "4", reason: "Random", specimenId: "444" }),
        driverId: "d2",
        driverName: "Bob",
      },
    ];

    const aliceIssues = filterDrugPairs(rows, {
      onlyIssues: true,
      q: "alice",
      extraHaystack: (r) => `${r.driverName} ${r.driverId}`,
    });
    expect(aliceIssues).toHaveLength(1);
    expect(aliceIssues[0]!.id).toBe("1");

    const randomIssues = filterDrugPairs(rows, {
      onlyIssues: true,
      reason: "Random",
    });
    expect(randomIssues.map((r) => r.id).sort()).toEqual(["1", "4"]);

    const bobRandom = filterDrugPairs(rows, {
      onlyIssues: true,
      reason: "Random",
      q: "bob",
      extraHaystack: (r) => `${r.driverName} ${r.driverId}`,
    });
    expect(bobRandom).toHaveLength(1);
    expect(bobRandom[0]!.id).toBe("4");
  });

  it("onlyIssues + status narrow still works after reset-to-all pattern", () => {
    const rows = [
      row("missing_fd", { id: "fd" }),
      row("missing_mr", { id: "mr" }),
      row("duplicate_review", { id: "dup" }),
      row("matched", { id: "ok" }),
    ];
    // Enabling Only Issues with status=all shows every issue category
    const allIssues = filterDrugPairs(rows, { onlyIssues: true, status: "all" });
    expect(allIssues.map((r) => r.id).sort()).toEqual(["dup", "fd", "mr"]);

    // Further narrow to Missing MRO
    const mrOnly = filterDrugPairs(rows, { onlyIssues: true, status: "missing_mr" });
    expect(mrOnly).toHaveLength(1);
    expect(mrOnly[0]!.id).toBe("mr");

    // Restrictive matched + onlyIssues → empty (Matched is never an issue)
    expect(filterDrugPairs(rows, { onlyIssues: true, status: "matched" })).toHaveLength(0);
  });

  it("pairing produces issue statuses that Only Issues keeps; matched dropped", () => {
    const mixed = pairDrugTestEvents([
      // matched
      ev({
        id: "f1",
        kind: "federal_drug",
        testingEventId: "te1",
        specimenId: "100",
        reason: "Random",
        collectionContext: "Lab",
        eventDate: "2024-01-01",
      }),
      ev({
        id: "m1",
        kind: "medical_review",
        testingEventId: "te1",
        specimenId: "100",
        reason: "Random",
        collectionContext: "Lab",
        eventDate: "2024-01-02",
      }),
      // missing_mr
      ev({
        id: "f2",
        kind: "federal_drug",
        testingEventId: "te2",
        specimenId: "200",
        reason: "Pre-Employment",
        collectionContext: "Lab",
      }),
      // missing_fd
      ev({
        id: "m2",
        kind: "medical_review",
        testingEventId: "te3",
        specimenId: "300",
        reason: "Follow-up",
        collectionContext: "Lab",
      }),
      // incomplete
      ev({ id: "inc", kind: "" as never, specimenId: "", reason: "", collectionContext: "" }),
      // review_needed (specimen mismatch same site/reason path)
      ev({
        id: "f3",
        kind: "federal_drug",
        testingEventId: "te4",
        specimenId: "A",
        reason: "Random",
        collectionContext: "SiteX",
      }),
      ev({
        id: "m3",
        kind: "medical_review",
        testingEventId: "te4",
        specimenId: "B",
        reason: "Random",
        collectionContext: "SiteX",
      }),
    ]);

    const statuses = new Set(mixed.map((r) => r.status));
    expect(statuses.has("matched")).toBe(true);
    expect(statuses.has("missing_mr")).toBe(true);
    expect(statuses.has("missing_fd")).toBe(true);
    expect(statuses.has("incomplete")).toBe(true);
    expect(statuses.has("review_needed")).toBe(true);

    const issues = filterDrugPairs(mixed, { onlyIssues: true });
    expect(issues.every((r) => r.status !== "matched")).toBe(true);
    expect(countDrugPairIssues(mixed)).toBe(issues.length);
    expect(countDrugPairIssues(mixed)).toBe(mixed.length - mixed.filter((r) => r.status === "matched").length);
  });

  it("duplicate_review rows count as issues; no silent merge", () => {
    const pairs = pairDrugTestEvents([
      ev({
        id: "f1",
        kind: "federal_drug",
        specimenId: "999",
        reason: "Random",
        collectionContext: "A",
      }),
      ev({
        id: "f2",
        kind: "federal_drug",
        specimenId: "999",
        reason: "Random",
        collectionContext: "B",
      }),
      ev({
        id: "m1",
        kind: "medical_review",
        specimenId: "999",
        reason: "Random",
        collectionContext: "C",
      }),
    ]);
    expect(pairs.every((r) => r.status === "duplicate_review")).toBe(true);
    const issues = filterDrugPairs(pairs, { onlyIssues: true });
    expect(issues).toHaveLength(pairs.length);
    expect(countDrugPairIssues(pairs)).toBe(pairs.length);
  });

  it("grouped vs ungrouped: same issue rows; empty onlyIssues vs error-style empty input", () => {
    type Named = DrugPairRow & { driverId: string; driverName: string };
    const rows: Named[] = [
      { ...row("missing_mr", { id: "a", reason: "Random" }), driverId: "d1", driverName: "Ann" },
      { ...row("matched", { id: "b", reason: "Random" }), driverId: "d1", driverName: "Ann" },
      { ...row("incomplete", { id: "c", reason: "Random" }), driverId: "d2", driverName: "Bea" },
    ];

    const filtered = filterDrugPairs(rows, { onlyIssues: true });
    expect(filtered).toHaveLength(2);

    // Ungrouped: flat list
    expect(filtered.map((r) => r.id).sort()).toEqual(["a", "c"]);

    // Grouped: same rows, keyed by driver
    const grouped = new Map<string, Named[]>();
    for (const r of filtered) {
      const list = grouped.get(r.driverId) ?? [];
      list.push(r);
      grouped.set(r.driverId, list);
    }
    expect(grouped.size).toBe(2);
    expect(grouped.get("d1")).toHaveLength(1);
    expect(grouped.get("d2")).toHaveLength(1);

    // Empty filter result (no issues) vs empty source (failed/empty load)
    expect(filterDrugPairs([], { onlyIssues: true })).toEqual([]);
    expect(filterDrugPairs([row("matched")], { onlyIssues: true })).toEqual([]);
    expect(countDrugPairIssues([row("matched")])).toBe(0);
  });

  it("does not invent issues from unverified medical result text", () => {
    const pairs = pairDrugTestEvents([
      ev({
        id: "f1",
        kind: "federal_drug",
        testingEventId: "te",
        specimenId: "555",
        reason: "Random",
        collectionContext: "Lab",
        notes: "NEGATIVE",
      }),
      ev({
        id: "m1",
        kind: "medical_review",
        testingEventId: "te",
        specimenId: "555",
        reason: "Random",
        collectionContext: "Lab",
        notes: "Positive / failed clearance",
      }),
    ]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]!.status).toBe("matched");
    expect(filterDrugPairs(pairs, { onlyIssues: true })).toHaveLength(0);
    expect(countDrugPairIssues(pairs)).toBe(0);
  });
});
