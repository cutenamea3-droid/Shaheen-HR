import { describe, expect, it } from "vitest";
import {
  buildBankToAccountingReminder,
  buildDailyAttendanceReminder,
  normalizeHrReminder,
  useHrReminders,
} from "@/admin/lib/hr-reminders";
import {
  normalizeHrStatement,
  normalizePerfFollowUp,
  usePerfFollowUps,
} from "@/admin/lib/perf-followups";

describe("Admin reminder / perf-followup hydrate guards", () => {
  it("normalizeHrReminder coerces title/due and drops bad due", () => {
    const ok = normalizeHrReminder({
      id: 1,
      title: 9,
      due: "2026-11-22",
      employeeName: null,
      note: { x: 1 },
      status: "open",
    });
    expect(ok?.title).toBe("9");
    expect(ok?.due).toBe("2026-11-22");
    expect(ok?.note).toBe("[object Object]");
    expect(normalizeHrReminder({ due: "nope", title: "x" })).toBeNull();
  });

  it("normalizePerfFollowUp / normalizeHrStatement coerce scalars", () => {
    const fu = normalizePerfFollowUp({
      employeeId: 2,
      due: "2026-11-22",
      title: true,
      status: "done",
      completedAt: "100",
    });
    expect(fu?.employeeId).toBe("2");
    expect(fu?.title).toBe("true");
    expect(fu?.completedAt).toBe(100);

    const st = normalizeHrStatement({
      employeeId: null,
      date: "2026-11-22",
      text: 3,
    });
    expect(st?.text).toBe("3");
    expect(normalizeHrStatement({ date: "bad", text: "x" })).toBeNull();
  });

  it("add paths stringify due before store", () => {
    const rem = useHrReminders.getState().add({
      title: "Guard rem",
      due: "2026-11-22" as unknown as string,
    });
    expect("error" in rem).toBe(false);
    if (!("error" in rem)) expect(typeof rem.due).toBe("string");

    const fu = usePerfFollowUps.getState().addFollowUp({
      employeeId: "e1",
      employeeName: "A",
      due: "2026-11-22",
      title: "Guard fu",
    });
    expect("error" in fu).toBe(false);
    if (!("error" in fu)) expect(typeof fu.due).toBe("string");
  });

  it("builds daily mission for previous-day attendance", () => {
    const mission = buildDailyAttendanceReminder("2026-11-03");
    expect(mission.title).toContain("2026-11-02");
    expect(mission.due).toBe("2026-11-03");
    expect(mission.systemKey).toBe("attendance-prev-day:2026-11-03");
  });

  it("dedupes system reminder keys in persisted reminders", () => {
    const bankMission = buildBankToAccountingReminder({
      employeeId: "emp-22",
      employeeName: "Hamza",
      due: "2026-11-03",
    });
    const first = useHrReminders.getState().addSystem(bankMission);
    const second = useHrReminders.getState().addSystem(bankMission);
    expect("error" in first).toBe(false);
    expect("error" in second).toBe(false);
    if ("error" in first || "error" in second) return;
    expect(first.id).toBe(second.id);
    expect(first.systemKey).toBe("bank-to-accounting:emp-22");
  });

  it("guards duplicate open manual reminders in the store", () => {
    const a = useHrReminders.getState().add({
      title: "Call accounting",
      due: "2026-12-07",
      employeeId: "e9",
    });
    const b = useHrReminders.getState().add({
      title: "Call accounting",
      due: "2026-12-07",
      employeeId: "e9",
    });
    expect("error" in a).toBe(false);
    expect("error" in b).toBe(true);
    if ("error" in b) expect(b.error).toMatch(/already exists/i);
  });

  it("completes system missions by key", () => {
    const mission = buildDailyAttendanceReminder("2026-12-07");
    const added = useHrReminders.getState().addSystem(mission);
    expect("error" in added).toBe(false);
    const n = useHrReminders.getState().completeBySystemKey(mission.systemKey);
    expect(n).toBe(1);
    const row = useHrReminders
      .getState()
      .reminders.find((r) => r.systemKey === mission.systemKey);
    expect(row?.status).toBe("done");
  });
});
