import seed from "@/admin/data/seed.json";
import { test, expect } from "vitest";
import {
  decideHrSync,
  hrAttendanceEntryCount,
  hrDayRecHasAttendance,
  isHrPayloadEmpty,
  isHrPayloadMissing,
  isHrSeedLike,
  isHrMeaningful,
  localAttendanceIsSubsetOfCloud,
  refuseSeedOrEmptyPush,
  shouldAutoPreferCloud,
} from "./hr-sync-protect";
import { needsExplicitConflictUx } from "./hr-sync-status";

const emptyShaped = {
  depts: [],
  employees: [],
  records: {},
  perf: {},
  tasks: [],
  settings: (seed as { settings: unknown }).settings,
  team: [],
  logs: [],
};

const richLocal = {
  depts: [{ id: "d1", name: "Ops", start: 0, end: 100 }],
  employees: [{ id: "e1", name: "Alex", deptId: "d1", afterHours: false }],
  records: { "2026-11-01": { e1: { status: "present", in: 480, out: 1020 } } },
  perf: {},
  tasks: [],
  settings: (seed as { settings: unknown }).settings,
  team: [],
  logs: [{ id: "l1", at: 1, who: "a", action: "edit" }],
};

test("missing/empty payloads detected (including key-shaped empties)", () => {
  expect(isHrPayloadMissing(null)).toBe(true);
  expect(isHrPayloadMissing(undefined)).toBe(true);
  expect(isHrPayloadMissing({})).toBe(true);
  expect(isHrPayloadEmpty(null)).toBe(true);
  expect(isHrPayloadEmpty({})).toBe(true);
  expect(isHrPayloadEmpty(emptyShaped)).toBe(true);
  expect(isHrPayloadEmpty(richLocal)).toBe(false);
  expect(isHrMeaningful(richLocal)).toBe(true);
  expect(isHrMeaningful(emptyShaped)).toBe(false);
});

test("bundled seed is seed-like even if logs differ", () => {
  expect(isHrSeedLike(seed)).toBe(true);
  expect(isHrSeedLike({ ...seed, logs: [{ id: "x", at: 9, who: "u", action: "Signed in" }] })).toBe(true);
  expect(isHrSeedLike(richLocal)).toBe(false);
  expect(isHrMeaningful(seed)).toBe(true); // seed has employees — richness alone is not enough
});

test("empty/missing cloud never applies — keep or push real local only", () => {
  expect(decideHrSync(richLocal, null)).toBe("push_local");
  expect(decideHrSync(richLocal, undefined)).toBe("push_local");
  expect(decideHrSync(richLocal, emptyShaped)).toBe("push_local");
  expect(decideHrSync(seed, null)).toBe("keep_local");
  expect(decideHrSync(seed, emptyShaped)).toBe("keep_local");
  expect(decideHrSync(emptyShaped, null)).toBe("keep_local");
});

test("meaningful cloud applies over seed/empty; unsynced real local keeps local", () => {
  expect(decideHrSync(seed, richLocal)).toBe("apply_cloud");
  expect(decideHrSync(emptyShaped, richLocal)).toBe("apply_cloud");
  expect(decideHrSync(richLocal, richLocal, { unsynced: false })).toBe("apply_cloud");
  expect(decideHrSync(richLocal, { ...richLocal, employees: [{ id: "e2", name: "Sam", deptId: "d1", afterHours: false }] }, { unsynced: true })).toBe(
    "keep_local",
  );
});

test("refuse seed/empty push over existing meaningful cloud", () => {
  expect(refuseSeedOrEmptyPush(seed, richLocal)).toBe(true);
  expect(refuseSeedOrEmptyPush(emptyShaped, richLocal)).toBe(true);
  expect(refuseSeedOrEmptyPush(richLocal, richLocal)).toBe(false);
  // Also refuse uploading pure seed into empty cloud (no auto-seed pollution).
  expect(refuseSeedOrEmptyPush(seed, null)).toBe(true);
  expect(refuseSeedOrEmptyPush(seed, emptyShaped)).toBe(true);
});

test("soft-refresh: roster-only local (Entered 0) auto-prefers cloud with punches", () => {
  const rosterOnly = {
    ...richLocal,
    records: {},
  };
  expect(hrAttendanceEntryCount(rosterOnly)).toBe(0);
  expect(isHrMeaningful(rosterOnly)).toBe(true); // employees still present
  expect(shouldAutoPreferCloud(rosterOnly, richLocal)).toBe(true);
  expect(decideHrSync(rosterOnly, richLocal, { unsynced: true })).toBe("apply_cloud");
  // Zero-attendance + prior local-only "unsynced" must still Prefer cloud (no sticky conflict).
  expect(
    needsExplicitConflictUx({
      localMeaningful: true,
      cloudMeaningful: true,
      diverge: true,
      pendingUnsynced: true,
      autoPreferCloud: shouldAutoPreferCloud(rosterOnly, richLocal),
    }),
  ).toBe(false);
  expect(refuseSeedOrEmptyPush(rosterOnly, richLocal)).toBe(true);
});

test("empty present stubs (0 entered look) do not count as punches — Prefer cloud", () => {
  expect(hrDayRecHasAttendance({ status: "present", in: null, out: null })).toBe(false);
  expect(hrDayRecHasAttendance({ status: "present", in: 480, out: 1020 })).toBe(true);
  expect(hrDayRecHasAttendance({ status: "leave" })).toBe(true);
  const stubLocal = {
    ...richLocal,
    // Roster + empty day stubs — Overview class: 0 entered / N missing
    records: {
      "2026-12-01": {
        e1: { status: "present", in: null, out: null, bin: null, bout: null },
      },
    },
  };
  expect(hrAttendanceEntryCount(stubLocal)).toBe(0);
  expect(shouldAutoPreferCloud(stubLocal, richLocal)).toBe(true);
  expect(decideHrSync(stubLocal, richLocal, { unsynced: true })).toBe("apply_cloud");
  expect(
    needsExplicitConflictUx({
      localMeaningful: true,
      cloudMeaningful: true,
      diverge: true,
      pendingUnsynced: true,
      autoPreferCloud: shouldAutoPreferCloud(stubLocal, richLocal),
    }),
  ).toBe(false);
});

test("dual meaningful with local punches still keep_local when unsynced", () => {
  const other = {
    ...richLocal,
    records: { "2026-11-02": { e1: { status: "present", in: 500, out: 1100 } } },
  };
  expect(shouldAutoPreferCloud(richLocal, other)).toBe(false);
  expect(decideHrSync(richLocal, other, { unsynced: true })).toBe("keep_local");
});

test("thinner local attendance that matches cloud on overlap Prefer cloud", () => {
  const cloudRicher = {
    ...richLocal,
    records: {
      "2026-11-01": { e1: { status: "present", in: 480, out: 1020 } },
      "2026-11-02": { e1: { status: "present", in: 500, out: 1100 } },
    },
  };
  expect(localAttendanceIsSubsetOfCloud(richLocal, cloudRicher)).toBe(true);
  expect(shouldAutoPreferCloud(richLocal, cloudRicher)).toBe(true);
  expect(decideHrSync(richLocal, cloudRicher, { unsynced: true })).toBe("apply_cloud");
  expect(
    needsExplicitConflictUx({
      localMeaningful: true,
      cloudMeaningful: true,
      diverge: true,
      pendingUnsynced: true,
      autoPreferCloud: shouldAutoPreferCloud(richLocal, cloudRicher),
    }),
  ).toBe(false);
});

test("divergent overlapping punch is not a subset — keep conflict path", () => {
  const cloudChanged = {
    ...richLocal,
    records: { "2026-11-01": { e1: { status: "present", in: 500, out: 1100 } } },
  };
  expect(localAttendanceIsSubsetOfCloud(richLocal, cloudChanged)).toBe(false);
  expect(shouldAutoPreferCloud(richLocal, cloudChanged)).toBe(false);
});
