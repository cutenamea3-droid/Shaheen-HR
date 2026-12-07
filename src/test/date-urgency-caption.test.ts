import { describe, expect, test } from "vitest";
import { dateUrgencyCaption, today } from "@/lib/alerts";

function isoOffset(days: number): string {
  const d = today();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

describe("dateUrgencyCaption", () => {
  test("overdue / today / soon / far / placeholders", () => {
    expect(dateUrgencyCaption(isoOffset(-4))).toBe("4d overdue");
    expect(dateUrgencyCaption(isoOffset(0))).toBe("Expires today");
    expect(dateUrgencyCaption(isoOffset(12))).toBe("12d left");
    expect(dateUrgencyCaption(isoOffset(45))).toBeNull();
    expect(dateUrgencyCaption("")).toBeNull();
    expect(dateUrgencyCaption("Old")).toBeNull();
    expect(dateUrgencyCaption("New driver")).toBeNull();
    expect(dateUrgencyCaption("not-a-date")).toBeNull();
  });
});
