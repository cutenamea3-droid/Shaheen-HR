import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DataTable } from "@/components/tracker/DataTable";
import * as store from "@/lib/store";
import { buildDriverSearchIndex, driverSearch } from "@/lib/driver-search";
import { buildSeed } from "@/lib/sections";

function roster() {
  const data = buildSeed();
  const row = data.sections.dmv.rows[0];
  const driverId = row.driverId;
  row.cells[0] = "Aléx\u00a0\u00a0Example";
  row.cells[1] = "TEST-12345";
  data.sections.medical.rows.find((r) => r.driverId === driverId)!.cells[0] = "Alexander Example";
  data.sections.info.rows.find((r) => r.driverId === driverId)!.cells[1] = "+1 (555) 010-2486";
  data.sections.ssccdl.rows.find((r) => r.driverId === driverId)!.cells[5] = "987654321";
  return { data, driverId };
}

test("finds names shown on the roster despite different spacing, order, spelling and aliases", () => {
  const { data, driverId } = roster();
  const snapshot = JSON.stringify(data);
  const entry = buildDriverSearchIndex(data).get(driverId);
  for (const query of [
    "  ALEX   EXAMPLE ",
    "example alex",
    "Alex-Example",
    "alexexample",
    "Alex\u200b Example",
    "al exam",
    "Alexander Example",
    "alex exampel",
  ]) {
    expect(driverSearch(query)(entry), query).toBeGreaterThan(0);
  }
  expect(driverSearch("alex example")(entry)).toBeGreaterThan(driverSearch("alex exampel")(entry));
  expect(driverSearch("alex unrelated")(entry)).toBe(0);
  expect(JSON.stringify(data)).toBe(snapshot);
});

test("searches linked CDL and phone numbers while retaining section-local search", () => {
  const { data, driverId } = roster();
  const entry = buildDriverSearchIndex(data).get(driverId);
  for (const query of ["test12345", "TEST 12345", "555-010-2486", "alex 0102486", driverId]) {
    expect(driverSearch(query)(entry), query).toBeGreaterThan(0);
  }
  expect(driverSearch("alex renewal")(entry, ["Pending renewal"])).toBeGreaterThan(0);
  expect(driverSearch("renewal")(entry)).toBe(0);
  expect(driverSearch("987654321")(entry)).toBe(0);
  expect(driverSearch("test12354")(entry)).toBe(0);
  expect(driverSearch("   ")(undefined)).toBeGreaterThan(0);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("DMV table keeps the matching row visible when searched by a linked name or phone", () => {
  const { data, driverId } = roster();
  for (const section of Object.values(data.sections)) {
    section.rows = section.rows.filter((row) => row.driverId === driverId);
  }
  vi.spyOn(store, "useData").mockReturnValue(data);
  render(<DataTable sectionId="dmv" />);
  const search = screen.getByRole("textbox", { name: "Search DMV Pull Notices" });
  expect(screen.getByText("Aléx\u00a0\u00a0Example", { normalizer: (s) => s })).toBeVisible();
  for (const query of ["  EXAMPLE   ALEX ", "alex exampel", "Alexander Example", "5550102486"]) {
    fireEvent.change(search, { target: { value: query } });
    expect(screen.getByText("Aléx\u00a0\u00a0Example", { normalizer: (s) => s })).toBeVisible();
  }
  fireEvent.change(search, { target: { value: "unrelated" } });
  expect(screen.getByText(/No rows match/)).toBeVisible();
});
