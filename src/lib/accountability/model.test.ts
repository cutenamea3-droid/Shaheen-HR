import { describe, expect, it } from "vitest";
import {
  changeWork, finalizeShiftReview, materialize, newAccount, shiftDay, shiftDue, totals,
  type Source,
} from "./model";

const now = Date.parse("2026-12-29T22:00:00Z");
const account = () => ({
  ...newAccount("hr", now), enabledFrom: "2026-12-29",
  settings: { zone: "Asia/Karachi", start: "18:00", end: "03:00", days: [1, 2, 3, 4, 5, 6], holidays: ["2026-12-30"] },
});
const finding: Source = {
  key: "employee:day", name: "Attendance finding", category: "HR", action: "finding",
  description: "Late", day: "2026-12-29", due: "2026-12-29T22:00:00.000Z", priority: "High",
};

describe("shift accountability", () => {
  it("preserves the working date after midnight and advances at the next shift start", () => {
    expect(shiftDay(Date.parse("2026-12-29T21:00:00Z"), account().settings)).toBe("2026-12-29");
    expect(shiftDay(Date.parse("2026-12-30T13:00:00Z"), account().settings)).toBe("2026-12-30");
    expect(shiftDue("2026-12-29", "03:00", account().settings)).toBe("2026-12-29T22:00:00.000Z");
  });

  it("generates working-day instances idempotently and retains deadlines through a holiday", () => {
    const base = account();
    for (const template of Object.values(base.templates)) {
      template.date = base.enabledFrom;
      template.since = base.enabledFrom;
    }
    const first = materialize(base, "2026-12-29", [], now, true);
    const id = "schedule:starter-0:2026-12-29";
    const through = materialize(first, "2026-12-31", [], now, true);
    expect(Object.keys(through.work)).toHaveLength(14);
    expect(through.work[id]).toBe(first.work[id]);
    expect(materialize(through, "2026-12-31", [], now, true)).toBe(through);
  });

  it("deduplicates linked findings, keeps unresolved actions, and requires explicit report send details", () => {
    const base = materialize(account(), "2026-12-29", [finding, finding], now, true);
    const item = Object.values(base.work).find((row) => row.sourceKey)!;
    expect(Object.values(base.work).filter((i) => i.sourceKey)).toHaveLength(1);
    expect(materialize(base, "2026-12-29", [], now, true).work[item.id]!.status).toBe("Pending");
    expect(() => changeWork(item, { status: "Not Applicable", notes: "" }, now)).toThrow(/reason/);
    const escalated = changeWork(item, { status: "Awaiting Response", stage: "Escalated to management", notes: "Sent for review" }, now);
    const resolved = changeWork(escalated, { status: "Completed", stage: "Resolved", notes: "Explanation reviewed" }, now + 1000);
    expect(resolved.history.map((h) => h.stage)).toEqual(["Finding identified", "Escalated to management", "Resolved"]);
    expect(totals([resolved], now + 1000)).toMatchObject({ completed: 1, missed: 1, onTime: 0 });
    expect(() => changeWork({ ...item, action: "report", sourceKey: "" }, { status: "Completed", notes: "" }, now)).toThrow(/report was sent/);
  });

  it("requires a separate reason for each unfinished critical or high-priority task", () => {
    const second: Source = { ...finding, key: "payroll:review", name: "Review payroll" };
    const nowInShift = Date.parse("2026-12-29T20:00:00Z");
    const state = materialize({ ...account(), templates: {} }, "2026-12-29", [finding, second], nowInShift, true);
    const [first, last] = Object.values(state.work);
    const reasons = { [first!.id]: "Waiting for supporting evidence" };
    expect(() => finalizeShiftReview(state, "2026-12-29", nowInShift, "Reviewed", reasons)).toThrow("Review payroll");
    const next = finalizeShiftReview(state, "2026-12-29", nowInShift, "Reviewed", {
      ...reasons, [last!.id]: "Waiting for Finance",
    });
    expect(next.reviews["2026-12-29"]?.[0]?.exceptions?.map((entry) => entry.reason)).toEqual([
      "Waiting for supporting evidence", "Waiting for Finance",
    ]);
    expect(next.work).toBe(state.work);
  });
});
