import { expect, test } from "vitest";
import {
  applyPaperworkReviews,
  canConfirmPaperwork,
  preEmploymentGaps,
} from "@/lib/driver-hr/drug-paperwork-review";
import {
  countDrugPairIssues,
  pairDrugTestEvents,
  type DrugTestEvent,
} from "@/lib/driver-hr/drug-tests";

const ccf: DrugTestEvent = {
  id: "ccf",
  driverId: "a",
  testingEventId: "pair",
  kind: "federal_drug",
  reason: "Pre-Employment",
  specimenId: "00123",
  eventDate: "2026-02-14",
  collectionContext: "",
  notes: "",
  createdAt: 1,
  updatedAt: "1",
};
const mro: DrugTestEvent = {
  ...ccf,
  id: "mro",
  kind: "medical_review",
  eventDate: "2026-02-12",
  updatedAt: "2",
};

test("confirmation clears the date review issue for the same record versions only", () => {
  const rows = pairDrugTestEvents([ccf, mro]);
  expect(canConfirmPaperwork(rows[0]!)).toBe(true);
  const review = {
    ccfId: ccf.id,
    mroId: mro.id,
    ccfVersion: "1",
    mroVersion: "2",
    reviewedAt: "2026-12-25",
  };
  const reviewed = applyPaperworkReviews(rows, [review]);
  expect(reviewed[0]!.status).toBe("reviewed");
  expect(countDrugPairIssues(reviewed)).toBe(0);
  const afterEdit = pairDrugTestEvents([ccf, { ...mro, updatedAt: "3" }]);
  expect(applyPaperworkReviews(afterEdit, [review])[0]!.status).toBe("review_needed");
  const mismatch = pairDrugTestEvents([ccf, { ...mro, specimenId: "Different" }]);
  expect(canConfirmPaperwork(mismatch[0]!)).toBe(false);
});

test("finds missing pre-employment documents, including drivers with no test records", () => {
  const roster = [
    { driverId: "a", name: "A" },
    { driverId: "b", name: "B" },
  ];
  const rows = pairDrugTestEvents([
    ccf,
    { ...mro, reason: "Random", testingEventId: "random" },
  ]).map((row) => ({ ...row, driverId: "a" }));
  const gaps = preEmploymentGaps(roster, rows);
  expect(gaps.map(({ missing }) => missing)).toEqual([
    ["medical_review"],
    ["federal_drug", "medical_review"],
  ]);
  const complete = pairDrugTestEvents([ccf, { ...mro, eventDate: "2026-02-16" }]).map((row) => ({
    ...row,
    driverId: "a",
  }));
  expect(preEmploymentGaps(roster, complete).map(({ driverId }) => driverId)).toEqual(["b"]);
});

test("same event IDs from different drivers never generate a pair", () => {
  const rows = pairDrugTestEvents([ccf, { ...mro, driverId: "b" }]);
  expect(rows).toHaveLength(2);
  expect(rows.every((row) => !(row.federal && row.medical))).toBe(true);
});
