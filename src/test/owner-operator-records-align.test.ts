import { expect, test } from "vitest";
import { applyDriverClass, isOwnerOperator, matchesListScope } from "@/lib/driver-meta";
import {
  ensureOwnerOperatorRecord,
  ownerOperatorRecordExists,
  REC_OWNERS_ID,
  syncOwnerOperatorRecords,
} from "@/lib/owner-operator-records";
import { buildSeed, cellsOf, type AppData } from "@/lib/sections";
import { RECORD_SECTION_IDS } from "@/lib/store";

function firstDmv(data: AppData) {
  const row = data.sections.dmv.rows[0];
  if (!row) throw new Error("seed missing dmv row");
  return row;
}

function ownerNames(data: AppData) {
  return new Set(
    (data.sections.rec_owners?.rows ?? [])
      .map((r) => (cellsOf(r)[0] ?? "").trim().toLowerCase())
      .filter(Boolean),
  );
}

test("seed Records Owner Operators stay separate from unclassified DMV (no invented class)", () => {
  const data = buildSeed();
  expect(RECORD_SECTION_IDS).toContain("rec_owners");
  const owners = ownerNames(data);
  expect(owners.has("shakeel ahmad")).toBe(true);
  expect(owners.has("mohammad riaz khan")).toBe(true);
  // Farid is on DMV as company — not auto-classified from Records names.
  const farid = data.sections.dmv.rows.find(
    (r) => (cellsOf(r)[0] ?? "").trim().toLowerCase() === "farid dabestani",
  );
  expect(farid).toBeTruthy();
  expect(farid!.driverClass).toBeUndefined();
  expect(isOwnerOperator(data, farid!.driverId)).toBe(false);
  expect(owners.has("farid dabestani")).toBe(false);
});

test("marking Owner Operator places membership in Records without touching DMV rows", () => {
  let data = buildSeed();
  const farid = data.sections.dmv.rows.find(
    (r) => (cellsOf(r)[0] ?? "").trim().toLowerCase() === "farid dabestani",
  )!;
  const id = farid.driverId;
  const dmvBefore = data.sections.dmv.rows.length;
  const ownersBefore = data.sections.rec_owners.rows.length;

  data = applyDriverClass(data, id, "owner_operator", 1_700_000_000_100);
  expect(isOwnerOperator(data, id)).toBe(true);
  expect(matchesListScope(data, id, "owner_operator")).toBe(true);

  const synced = syncOwnerOperatorRecords(data);
  data = synced.data;
  expect(synced.addedDriverIds).toContain(id);
  expect(ownerOperatorRecordExists(data, id, "Farid Dabestani")).toBe(true);

  // Compliance rows preserved (Farid stays on DMV — safe link only).
  expect(data.sections.dmv.rows.length).toBe(dmvBefore);
  expect(data.sections.dmv.rows.some((r) => r.driverId === id)).toBe(true);

  // Existing Records people kept; Farid added once.
  expect(data.sections.rec_owners.rows.length).toBe(ownersBefore + 1);
  const names = ownerNames(data);
  expect(names.has("shakeel ahmad")).toBe(true);
  expect(names.has("mohammad riaz khan")).toBe(true);
  expect(names.has("farid dabestani")).toBe(true);

  const membership = data.sections.rec_owners.rows.find((r) => r.driverId === id)!;
  expect(membership.cells[1]).toMatch(/membership/i);
});

test("ensureOwnerOperatorRecord is idempotent and never duplicates by name or id", () => {
  let data = buildSeed();
  const row = firstDmv(data);
  data = applyDriverClass(data, row.driverId, "owner_operator");
  const once = ensureOwnerOperatorRecord(data, row.driverId);
  expect(once.added).toBe(true);
  const twice = ensureOwnerOperatorRecord(once.data, row.driverId);
  expect(twice.added).toBe(false);
  expect(twice.data.sections.rec_owners.rows.length).toBe(
    once.data.sections.rec_owners.rows.length,
  );
  // Name-only path also no-ops once card exists.
  const name = (cellsOf(row)[0] ?? "").trim();
  const thrice = ensureOwnerOperatorRecord(twice.data, "other_id_should_not_matter_if_name", name);
  // Different driverId + same name → treat as existing person (no duplicate card).
  expect(thrice.added).toBe(false);
});

test("demote to Company leaves Records files intact", () => {
  let data = buildSeed();
  const farid = data.sections.dmv.rows.find(
    (r) => (cellsOf(r)[0] ?? "").trim().toLowerCase() === "farid dabestani",
  )!;
  data = applyDriverClass(data, farid.driverId, "owner_operator");
  data = syncOwnerOperatorRecords(data).data;
  const ownersCount = data.sections.rec_owners.rows.length;
  expect(ownerOperatorRecordExists(data, farid.driverId)).toBe(true);

  data = applyDriverClass(data, farid.driverId, "company");
  // Sync must not remove Records on demote.
  data = syncOwnerOperatorRecords(data).data;
  expect(data.sections.rec_owners.rows.length).toBe(ownersCount);
  expect(ownerOperatorRecordExists(data, farid.driverId, "Farid Dabestani")).toBe(true);
  expect(isOwnerOperator(data, farid.driverId)).toBe(false);
});

test("sync does not invent Owner Op class from Records-only names", () => {
  const data = syncOwnerOperatorRecords(buildSeed()).data;
  // Shakeel / Riaz stay Records-only; DMV rows with those names still absent / unclassified.
  for (const r of data.sections.dmv.rows) {
    const n = (cellsOf(r)[0] ?? "").trim().toLowerCase();
    if (n === "shakeel ahmad" || n === "mohammad riaz khan") {
      expect(r.driverClass).not.toBe("owner_operator");
    }
  }
  expect(data.sections[REC_OWNERS_ID].rows.length).toBe(
    buildSeed().sections.rec_owners.rows.length,
  );
});
