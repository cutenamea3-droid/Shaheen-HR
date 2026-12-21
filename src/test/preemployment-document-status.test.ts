import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { complianceScore } from "@/lib/alerts";
import { isLinkedPreEmploymentStatus, withPreEmploymentDocuments } from "@/lib/driver-hr/preemployment-document-status";
import { buildSeed, type Row } from "@/lib/sections";

const migrationDir = "supabase/migrations";
const migration = readdirSync(migrationDir).find((name) => name.endsWith("_driver_preemployment_document_presence.sql"))!;

it("overlays only missing Pre-Employment document statuses without changing saved Other Docs", () => {
  const data = buildSeed();
  const cells = Array<string>(16).fill("");
  cells[8] = "Missing";
  cells[9] = "Missing";
  cells[10] = "Valid";
  const original: Row = { id: "doc1", driverId: "driver1", cells };
  const override: Row = { ...original, id: "doc2", driverId: "driver2", cells: cells.map((v, i) => i === 8 ? "Invalid" : v) };
  data.sections.docs!.rows = [original, override];
  const view = withPreEmploymentDocuments(data, new Map([
    ["driver1", { chainOfCustody: true, drugTest: true }],
    ["driver2", { chainOfCustody: true, drugTest: true }],
  ]));
  const [row, manual] = view.sections.docs!.rows;
  expect(row!.cells.slice(8, 11)).toEqual(["Valid", "Valid", "Valid"]);
  expect(manual!.cells.slice(8, 11)).toEqual(["Invalid", "Valid", "Valid"]);
  expect(complianceScore(row!)).toBe(25);
  expect(isLinkedPreEmploymentStatus(row!, 8)).toBe(true);
  expect(isLinkedPreEmploymentStatus(row!, 9)).toBe(true);
  expect(isLinkedPreEmploymentStatus(row!, 10)).toBe(false);
  expect(original.cells.slice(8, 10)).toEqual(["Missing", "Missing"]);
  expect(withPreEmploymentDocuments(data, new Map())).toBe(data);
  expect(view.sections.queries).toBe(data.sections.queries);
});

describe("Pre-Employment paperwork RPC", () => {
  it("returns checklist flags for active portal accounts, with precise reason, driver, pairing and deletion checks", async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        CREATE ROLE anon;
        CREATE ROLE authenticated;
        CREATE SCHEMA auth;
        CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;
        CREATE FUNCTION public.driver_portal_can_access() RETURNS boolean LANGUAGE sql STABLE AS
        $$ SELECT current_setting('test.portal_active', true) = 'yes' $$;
        CREATE TABLE public.driver_drug_test_events (
          id int GENERATED ALWAYS AS IDENTITY, driver_id text, testing_event_id text, kind text,
          specimen_id text, reason text, collection_context text DEFAULT '', event_date text DEFAULT '', deleted_at timestamptz
        );
        ALTER TABLE public.driver_drug_test_events ENABLE ROW LEVEL SECURITY;
        INSERT INTO public.driver_drug_test_events(driver_id, testing_event_id, kind, specimen_id, reason, event_date) VALUES
          ('matched', 't1', 'federal_drug', '00-123', 'Pre-Employment', '2026-12-15'),
          ('matched', 't1', 'medical_review', '00123', 'Pre Employer' , '2026-12-16'),
          ('random', 'r1', 'federal_drug', '234', 'Random', ''),
          ('random', 'r1', 'medical_review', '234', 'Random', ''),
          ('post', 'p1', 'federal_drug', '345', 'Post-Accident', ''),
          ('post', 'p1', 'medical_review', '345', 'Post-Accident', ''),
          ('partial', 'c1', 'federal_drug', '456', 'Pre-Employment', ''),
          ('mro_only', 'm1', 'medical_review', '456', 'Pre-Employment', ''),
          ('legacy', 'l1', 'federal_drug', '567', 'Pre-Employment', '2026-12-15'),
          ('legacy', 'l2', 'medical_review', '567', 'preemp', '2026-12-16'),
          ('date_conflict', 'd1', 'federal_drug', '678', 'Pre-Employment', '2026-12-16'),
          ('date_conflict', 'd1', 'medical_review', '678', 'Pre-Employment', '2026-12-15'),
          ('duplicate', 'x1', 'federal_drug', '789', 'Pre-Employment', ''),
          ('duplicate', 'x2', 'federal_drug', '789', 'Pre-Employment', ''),
          ('duplicate', 'x3', 'medical_review', '789', 'Pre-Employment', ''),
          ('mismatch', 'bad', 'federal_drug', '012', 'Pre-Employment', ''),
          ('mismatch', 'bad', 'medical_review', '013', 'Pre-Employment', ''),
          ('mismatch', 'other', 'medical_review', '012', 'Pre-Employment', ''),
          ('blank_specimen', 'b1', 'federal_drug', '', 'Pre-Employment', '');
      `);
      await db.exec(readFileSync(`${migrationDir}/${migration}`, "utf8"));
      const rpc = "select * from public.driver_preemployment_document_presence()";
      await db.exec("SET ROLE anon");
      await expect(db.query(rpc)).rejects.toThrow(/permission denied/);
      await db.exec("SET ROLE authenticated");
      await expect(db.query(rpc)).rejects.toThrow(/Active Driver Compliance/);
      await db.exec("SET test.uid = '11111111-1111-1111-1111-111111111111'; SET test.portal_active = 'no'");
      await expect(db.query(rpc)).rejects.toThrow(/Active Driver Compliance/);
      await db.exec("SET test.portal_active = 'yes'");
      await expect(db.query('select specimen_id from public.driver_drug_test_events')).rejects.toThrow(/permission denied/);
      const expected = (driver_id: string, drug_test = false) => ({ driver_id, chain_of_custody: true, drug_test });
      expect((await db.query(rpc)).rows).toEqual([
        expected("date_conflict"), expected("duplicate"), expected("legacy", true),
        expected("matched"), expected("mismatch"), expected("partial"),
      ]);
      await db.exec(`RESET ROLE; UPDATE public.driver_drug_test_events SET reason = 'Pre Employment' WHERE driver_id='matched' AND kind='medical_review'; SET ROLE authenticated`);
      expect((await db.query(rpc)).rows).toContainEqual(expected("matched", true));
      await db.exec(`RESET ROLE; UPDATE public.driver_drug_test_events SET deleted_at=now() WHERE driver_id='matched' AND kind='medical_review'; SET ROLE authenticated`);
      expect((await db.query(rpc)).rows).toContainEqual(expected("matched"));
    } finally {
      await db.close();
    }
  }, 20_000);
});
