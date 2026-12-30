import { expect, it } from "vitest";
import { buildSeed, type Row } from "@/lib/sections";
import { activeDriverTaskScope, activeDriverWork, driverSources } from "./driver-sources";
import { finalizeShiftReview, materialize, newAccount, shiftDay } from "./model";

it("keeps only active company drivers in the source, task counts, and shift review", () => {
  const data = buildSeed();
  for (const section of Object.values(data.sections)) section.rows = [];
  const oldDate = "2000-01-01";
  const rows: Row[] = [
    { id: "company", driverId: "company", cells: ["Company", "", "Expired", oldDate], status: "active" },
    { id: "owner", driverId: "owner", cells: ["Owner", "", "Expired", oldDate], status: "active" },
    { id: "inactive", driverId: "inactive", cells: ["Inactive", "", "Expired", oldDate], status: "inactive" },
    { id: "leave", driverId: "leave", cells: ["Leave", "", "Expired", oldDate], status: "leave" },
    { id: "new", driverId: "new", cells: ["New", "", "Expired", oldDate], status: "active", rosterKind: "new" },
  ];
  data.sections.dmv.rows = rows;
  const now = Date.parse("2026-12-30T20:00:00Z");
  const base = { ...newAccount("driver", now), templates: {} };
  const day = shiftDay(now, base.settings);
  const initial = materialize(base, day, driverSources(base, day, data), now, true);
  const savedOwner = Object.values(initial.work).find((item) => item.target === "dmv/owner")!;

  data.sections.info.rows = [{ id: "owner-identity", driverId: "owner", cells: ["Owner"], driverClass: "owner_operator" }];
  const scope = activeDriverTaskScope(data);
  const include = (item: typeof savedOwner) => activeDriverWork(scope, item);
  const sources = driverSources(base, day, data, scope);
  expect(new Set(sources.map((item) => item.target))).toEqual(new Set(["dmv/company"]));

  const refreshed = materialize(initial, day, sources, now, true, include);
  expect(refreshed.work[savedOwner.id]).toEqual(savedOwner);
  expect(Object.values(refreshed.work).filter(include).map((item) => item.target)).toEqual(["dmv/company"]);
  const active = Object.values(refreshed.work).find(include)!;
  const review = finalizeShiftReview(refreshed, day, now, "", { [active.id]: "Waiting for renewal." }, include);
  expect(review.reviews[day]?.[0]?.unfinished).toEqual([active.id]);
  expect(review.reviews[day]?.[0]?.totals.assigned).toBe(1);
});
