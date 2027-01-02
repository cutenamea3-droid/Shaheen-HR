import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
  vi.useRealTimers();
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

test("DMV Expiring Soon counts and filters the yellow warnings in the current roster", () => {
  vi.setSystemTime(new Date(2026, 11, 31, 12));
  const data = buildSeed();
  for (const section of Object.values(data.sections)) section.rows = [];
  const dmv = (id: string, name: string, status: string, expires: string, state = "CA") => ({
    id, driverId: id, status: "active" as const,
    cells: [name, "", status, expires, "", "", "Active", "", state],
  });
  data.sections.dmv.rows = [
    dmv("due-today", "Today Driver", "Valid", "2026-12-31"),
    dmv("applied-soon", "Applied Driver", "Applied", "2027-01-19"),
    dmv("out-of-state", "Outstate Driver", "Valid", "2027-01-19", "TX"),
    dmv("outside-window", "Later Driver", "Valid", "2027-01-19"),
    dmv("expired", "Expired Driver", "Applied", "2026-12-30"),
    dmv("no-date", "Undated Driver", "Applied", "Other state"),
    { ...dmv("owner", "Owner Example", "Applied", "2027-01-08"), driverClass: "owner_operator" },
  ];
  vi.spyOn(store, "useData").mockReturnValue(data);
  render(<DataTable sectionId="dmv" />);

  const soon = screen.getByRole("button", { name: "Expiring Soon (3)" });
  fireEvent.click(soon);
  expect(soon).toHaveAttribute("aria-pressed", "true");
  for (const name of ["Today Driver", "Applied Driver", "Outstate Driver"]) {
    expect(screen.getByText(name)).toBeVisible();
  }
  for (const name of ["Later Driver", "Expired Driver", "Undated Driver", "Owner Example"]) {
    expect(screen.queryByText(name)).not.toBeInTheDocument();
  }
  const search = screen.getByRole("textbox", { name: "Search DMV Pull Notices" });
  fireEvent.change(search, { target: { value: "Applied Driver" } });
  expect(screen.getByRole("button", { name: "Expiring Soon (1)" })).toBeVisible();
  fireEvent.change(search, { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: /Expired only/ }));
  expect(soon).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByText("Expired Driver")).toBeVisible();
  expect(screen.queryByText("Applied Driver")).not.toBeInTheDocument();
});

test("DMV shows a read-only Medical Exp. beside Exact Expiration without counting it as a DMV issue", () => {
  const data = buildSeed();
  for (const section of Object.values(data.sections)) section.rows = [];
  data.sections.dmv.rows = [
    { id: "dmv-one", driverId: "driver-one", cells: ["DMV Driver", "", "Valid", "2099-01-01", "NONE", "", "Active"] },
    { id: "dmv-two", driverId: "driver-two", cells: ["Driver Without Medical", "", "Valid", "2099-01-02", "NONE", "", "Active"] },
  ];
  data.sections.medical.rows = [
    { id: "med-one", driverId: "driver-one", cells: ["Medical Alias", "Expired", "2020-01-03"] },
    { id: "med-other", driverId: "unrelated", cells: ["Driver Without Medical", "Valid", "2099-06-01"] },
  ];
  const saved = JSON.stringify(data);
  vi.spyOn(store, "useData").mockReturnValue(data);
  const { rerender } = render(<DataTable sectionId="dmv" />);

  const exact = screen.getByRole("columnheader", { name: "Exact Expiration" });
  const medical = screen.getByRole("columnheader", { name: "Medical Exp." });
  expect(exact.nextElementSibling).toBe(medical);
  const row = screen.getByRole("row", { name: /DMV Driver/ });
  expect(within(row).getByText("Jan 3, 2020")).toHaveAttribute("datetime", "2020-01-03");
  expect(within(row).queryByRole("button", { name: /Jan 3, 2020/ })).not.toBeInTheDocument();
  const withoutMedical = screen.getByRole("row", { name: /Driver Without Medical/ });
  const medicalColumnIndex = (medical as HTMLTableCellElement).cellIndex;
  expect(within(withoutMedical).getAllByRole("cell")[medicalColumnIndex]).toHaveTextContent("—");
  fireEvent.click(screen.getByRole("button", { name: "Only Issues (0)" }));
  expect(screen.queryByText("DMV Driver")).not.toBeInTheDocument();
  expect(JSON.stringify(data)).toBe(saved);

  rerender(<DataTable sectionId="medical" />);
  expect(screen.queryByRole("columnheader", { name: "Medical Exp." })).not.toBeInTheDocument();
});
