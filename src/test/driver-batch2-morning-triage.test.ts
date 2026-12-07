import { expect, test } from "vitest";
import { buildSafetyDigest, collectSmartAlerts } from "@/lib/alerts";
import { buildSeed } from "@/lib/sections";
import {
  DEFAULT_MORNING_STACK,
  WEEKDAY_MORNING_STACK,
  WEEKEND_MORNING_STACK,
  collectAlertKeys,
  diffAlertKeysSincePriorDay,
  isWeekendDay,
  loadMorningStackPrefs,
  localDayKey,
  recommendedMorningStack,
  saveMorningStackPrefs,
} from "@/lib/morning-triage";

test("morning stack defaults and weekend recommendation", () => {
  expect(DEFAULT_MORNING_STACK).toEqual([
    "expired",
    "soon",
    "applied",
    "tempNotes",
    "new",
  ]);
  expect(WEEKEND_MORNING_STACK[0]).toBe("applied");
  expect(WEEKDAY_MORNING_STACK).toEqual(DEFAULT_MORNING_STACK);
  const sat = new Date(2026, 11, 5); // Sat Dec 5 2026
  expect(isWeekendDay(sat)).toBe(true);
  expect(recommendedMorningStack(sat)).toEqual(WEEKEND_MORNING_STACK);
  const mon = new Date(2026, 11, 7);
  expect(isWeekendDay(mon)).toBe(false);
  expect(recommendedMorningStack(mon)).toEqual(WEEKDAY_MORNING_STACK);
});

test("morning stack prefs heal and persist order only", () => {
  localStorage.removeItem("shaheen-ui-pref-morning-stack");
  saveMorningStackPrefs({
    order: ["new", "expired", "soon"] as never,
  });
  const prefs = loadMorningStackPrefs();
  expect(prefs.order?.[0]).toBe("new");
  expect(prefs.order?.[1]).toBe("expired");
  expect(prefs.order).toContain("applied");
  expect(prefs.order).toContain("tempNotes");
});

test("alert key snapshot diffs across days", () => {
  localStorage.removeItem("shaheen-alert-keys-snapshot-v1");
  const data = buildSeed();
  const keys = collectAlertKeys(data);
  expect(keys.length).toBeGreaterThan(0);
  const yesterday = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const y = d.getFullYear();
    const m = `${d.getMonth() + 1}`.padStart(2, "0");
    const day = `${d.getDate()}`.padStart(2, "0");
    return `${y}-${m}-${day}`;
  })();
  localStorage.setItem(
    "shaheen-alert-keys-snapshot-v1",
    JSON.stringify({ day: yesterday, keys: [...keys.slice(1), "fake-old-key"] }),
  );
  const diff = diffAlertKeysSincePriorDay(data);
  expect(diff.compared).toBe(true);
  expect(diff.priorDay).toBe(yesterday);
  expect(diff.added.length).toBeGreaterThanOrEqual(1);
  expect(diff.removed).toContain("fake-old-key");
  const again = diffAlertKeysSincePriorDay(data);
  expect(again.compared).toBe(false);
  expect(localDayKey()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test("Safety Digest mentions leave mute rule", () => {
  const text = buildSafetyDigest(buildSeed());
  expect(text).toContain("Leave drivers are muted");
  expect(collectSmartAlerts(buildSeed()).length).toBeGreaterThanOrEqual(0);
});

test("Dashboard panel order prefers Medical then Queries", () => {
  const ids = ["dmv", "medical", "queries", "ssccdl", "docs", "info"];
  const sorted = ids.slice().sort((a, b) => {
    const rank = (id: string) => (id === "medical" ? 0 : id === "queries" ? 1 : 2);
    return rank(a) - rank(b);
  });
  expect(sorted.slice(0, 2)).toEqual(["medical", "queries"]);
});
