import { beforeEach, describe, expect, it } from "vitest";
import {
  buildMonthCloseLeaveReminder,
  normalizeHrReminder,
  useHrReminders,
} from "./hr-reminders";

describe("hr-reminders batch B", () => {
  beforeEach(() => {
    useHrReminders.setState({ reminders: [] });
  });

  it("normalizes snoozed + pinned fields", () => {
    const r = normalizeHrReminder({
      id: "a",
      title: "t",
      due: "2026-12-08",
      status: "snoozed",
      pinned: true,
      createdAt: 1,
    });
    expect(r?.status).toBe("snoozed");
    expect(r?.pinned).toBe(true);
  });

  it("snoozes to tomorrow and hides until due", () => {
    const added = useHrReminders.getState().add({
      title: "Check bank",
      due: "2026-12-07",
    });
    expect("id" in added).toBe(true);
    if (!("id" in added)) return;
    const res = useHrReminders.getState().snoozeUntilTomorrow(added.id, "2026-12-07");
    expect(res).toEqual({ ok: true });
    const row = useHrReminders.getState().reminders.find((x) => x.id === added.id)!;
    expect(row.status).toBe("snoozed");
    expect(row.due).toBe("2026-12-08");
    expect(useHrReminders.getState().dueOnOrBefore("2026-12-07")).toHaveLength(0);
    expect(useHrReminders.getState().dueOnOrBefore("2026-12-08")).toHaveLength(1);
  });

  it("enforces pin limit of 3", () => {
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      const r = useHrReminders.getState().add({ title: `M${i}`, due: "2026-12-07" });
      if ("id" in r) ids.push(r.id);
    }
    expect(useHrReminders.getState().setPinned(ids[0]!, true)).toEqual({ ok: true });
    expect(useHrReminders.getState().setPinned(ids[1]!, true)).toEqual({ ok: true });
    expect(useHrReminders.getState().setPinned(ids[2]!, true)).toEqual({ ok: true });
    expect(useHrReminders.getState().setPinned(ids[3]!, true)).toEqual({
      error: "Pin limit is 3 missions",
    });
  });

  it("builds month-close leave reminder template", () => {
    const t = buildMonthCloseLeaveReminder("2026-12");
    expect(t.title).toContain("month close");
    expect(t.due).toBe("2026-12-28");
  });
});

describe("weekday-only attendance mission", () => {
  it("skips Sunday previous day and company off dates", async () => {
    const { shouldCreateAttendanceMission } = await import("./hr-reminders");
    // 2026-12-07 is Monday → prev Sunday → skip
    expect(shouldCreateAttendanceMission("2026-12-07")).toBe(false);
    // 2026-12-08 is Tuesday → prev Monday → create
    expect(shouldCreateAttendanceMission("2026-12-08")).toBe(true);
    // Company Paid Off on prev day → skip
    expect(shouldCreateAttendanceMission("2026-12-09", ["2026-12-08"])).toBe(false);
  });
});
