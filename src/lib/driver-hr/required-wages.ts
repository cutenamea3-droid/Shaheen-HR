import { SECTIONS, rowsOf, type AppData } from "@/lib/sections";
import {
  RATE_FIELD_DEFS,
  normalizeRateInput,
  type DriverRateCard,
} from "./rate-card-types";

export const WAGE_RATE_FIELDS = [
  ...RATE_FIELD_DEFS.filter(({ key }) =>
    ["loadedCpm", "emptyCpm", "perDiem", "stopPay"].includes(key),
  ),
  { key: "stopCount", label: "Number of stops" },
];

export function wageDriverIds(data: AppData): Set<string> {
  return new Set(
    SECTIONS.flatMap(({ id }) =>
      rowsOf(data.sections[id])
        .filter((row) => row?.wageDetailsRequired === true)
        .map(({ driverId }) => driverId),
    ),
  );
}

export function normalizeWageRate(key: string, value: string): string | null {
  const rate = normalizeRateInput(value);
  if (rate === null || rate.startsWith("-")) return null;
  if (key === "stopCount" && rate !== "" && !/^\d+$/.test(rate)) return null;
  return rate;
}

export function missingWageFields(card: DriverRateCard): string[] {
  return WAGE_RATE_FIELDS.filter(({ key }) => key === "loadedCpm" || key === "emptyCpm")
    .filter(({ key }) => !normalizeWageRate(key, card.rates?.[key] ?? ""))
    .map(({ label }) => label);
}
