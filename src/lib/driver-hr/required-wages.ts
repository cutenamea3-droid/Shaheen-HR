import { SECTIONS, rowsOf, type AppData } from "@/lib/sections";
import {
  RATE_FIELD_DEFS,
  RATE_PAY_METHOD_OPTIONS,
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
  const missing = WAGE_RATE_FIELDS.filter(
    ({ key }) => !normalizeWageRate(key, card.rates?.[key] ?? ""),
  ).map(({ label }) => label);
  if (!card.payMethod || !RATE_PAY_METHOD_OPTIONS.some(({ value }) => value === card.payMethod)) {
    missing.push("Pay Method");
  }
  return missing;
}
