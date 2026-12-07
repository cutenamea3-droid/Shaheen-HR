import { describe, expect, it } from "vitest";
import {
  missPunchReviewPriority,
  sortReviewRowsByMissPunchFirst,
} from "./attendance-review-order";

describe("attendance-review-order", () => {
  it("ranks miss punch and missing out ahead of other review", () => {
    expect(missPunchReviewPriority({ missPunch: true, inMissingOut: false })).toBe(0);
    expect(missPunchReviewPriority({ missPunch: false, inMissingOut: true })).toBe(0);
    expect(missPunchReviewPriority({ missPunch: false, inMissingOut: false })).toBe(1);
  });

  it("sorts miss-punch rows first without reordering equals", () => {
    const rows = [
      { id: "late", missPunch: false, inMissingOut: false },
      { id: "miss", missPunch: true, inMissingOut: false },
      { id: "open", missPunch: false, inMissingOut: true },
      { id: "note", missPunch: false, inMissingOut: false },
    ];
    const sorted = sortReviewRowsByMissPunchFirst(rows, (r) =>
      missPunchReviewPriority({ missPunch: r.missPunch, inMissingOut: r.inMissingOut }),
    );
    expect(sorted.map((r) => r.id)).toEqual(["miss", "open", "late", "note"]);
  });
});
