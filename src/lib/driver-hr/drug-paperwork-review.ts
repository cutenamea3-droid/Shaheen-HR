import {
  collectionVsReviewDateCompatibility,
  normalizeDrugReason,
  normalizeSpecimenId,
  type DrugDocKind,
  type DrugPairRow,
} from "./drug-tests";
import type { RosterDriverRef } from "./roster-drivers";

export type DrugPaperworkReview = {
  ccfId: string;
  mroId: string;
  ccfVersion: string;
  mroVersion: string;
  reviewedAt: string;
};

export function canConfirmPaperwork(row: DrugPairRow) {
  const { federal, medical } = row;
  if (row.status !== "review_needed" || !federal || !medical) return false;
  const specimen = normalizeSpecimenId(federal.specimenId);
  const reason = normalizeDrugReason(federal.reason);
  return Boolean(
    specimen &&
    reason &&
    federal.updatedAt &&
    medical.updatedAt &&
    federal.driverId === medical.driverId &&
    specimen === normalizeSpecimenId(medical.specimenId) &&
    reason === normalizeDrugReason(medical.reason) &&
    collectionVsReviewDateCompatibility(federal.eventDate, medical.eventDate) === "ambiguous",
  );
}

export function applyPaperworkReviews<T extends DrugPairRow>(
  rows: T[],
  reviews: DrugPaperworkReview[],
): T[] {
  const byPair = new Map(reviews.map((r) => [r.ccfId + ":" + r.mroId, r]));
  return rows.map((row) => {
    if (!canConfirmPaperwork(row)) return row;
    const review = byPair.get(row.federal?.id + ":" + row.medical?.id);
    if (
      !review ||
      review.ccfVersion !== row.federal?.updatedAt ||
      review.mroVersion !== row.medical?.updatedAt
    )
      return row;
    return {
      ...row,
      status: "reviewed",
      warning: "Date order acknowledged.",
      reviewedAt: review.reviewedAt,
    };
  });
}

export function preEmploymentGaps(
  roster: RosterDriverRef[],
  rows: (DrugPairRow & { driverId: string })[],
) {
  const byDriver = new Map<string, DrugPairRow[]>();
  for (const row of rows) {
    if (
      ![row.federal?.reason, row.medical?.reason].some(
        (reason) => normalizeDrugReason(reason) === "pre-employment",
      )
    )
      continue;
    const tests = byDriver.get(row.driverId) ?? [];
    tests.push(row);
    byDriver.set(row.driverId, tests);
  }
  return roster.flatMap((driver) => {
    const rows = byDriver.get(driver.driverId) ?? [];
    const ccf = rows.filter((row) => normalizeDrugReason(row.federal?.reason) === "pre-employment");
    const mro = rows.filter((row) => normalizeDrugReason(row.medical?.reason) === "pre-employment");
    if (
      ccf.some(
        (row) => mro.includes(row) && (row.status === "matched" || row.status === "reviewed"),
      )
    ) {
      return [];
    }
    const missing: DrugDocKind[] = [];
    if (!ccf.length) missing.push("federal_drug");
    if (!mro.length) missing.push("medical_review");
    return [{ ...driver, missing, rows }];
  });
}
