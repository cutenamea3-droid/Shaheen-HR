/**
 * Pure helpers for Attendance Review ordering — miss-punch / open out first.
 */

export function missPunchReviewPriority(opts: {
  missPunch: boolean;
  inMissingOut: boolean;
}): number {
  if (opts.missPunch || opts.inMissingOut) return 0;
  return 1;
}

/** Stable sort: miss-punch / missing clock-out rows before other review rows. */
export function sortReviewRowsByMissPunchFirst<T>(
  rows: T[],
  priorityOf: (row: T) => number,
): T[] {
  return [...rows].sort((a, b) => {
    const d = priorityOf(a) - priorityOf(b);
    return d !== 0 ? d : 0;
  });
}
