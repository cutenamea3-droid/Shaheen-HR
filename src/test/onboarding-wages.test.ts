import { afterEach, expect, test, vi } from "vitest";
import { getOnboardingWages, saveOnboardingWages } from "@/lib/driver-hr/rate-card-api";
import { useRateCardMock } from "@/lib/driver-hr/rate-card-mock";
import { emptyRateCard } from "@/lib/driver-hr/rate-card-types";
import { missingWageFields, wageDriverIds } from "@/lib/driver-hr/required-wages";
import { addDriver, deleteDriver, getData, setDriverRosterKind } from "@/lib/store";
import { buildSeed } from "@/lib/sections";

afterEach(() => {
  useRateCardMock.getState().clearAll();
  vi.unstubAllEnvs();
});

test("onboarding marks only newly added drivers, even after promotion to the active roster", () => {
  const seed = buildSeed();
  expect(wageDriverIds(seed).size).toBe(0);
  const result = addDriver(
    {
      info: ["Wage Requirement Test Driver", "", "", "TX"],
      dmv: ["Wage Requirement Test Driver", "98124657"],
    },
    { licenseState: "TX" },
  );
  if (!result.ok) throw Error(result.error);
  try {
    expect(wageDriverIds(getData()).has(result.driverId)).toBe(true);
    setDriverRosterKind(result.driverId, "roster");
    expect(wageDriverIds(getData()).has(result.driverId)).toBe(true);
  } finally {
    deleteDriver(result.driverId);
  }
});

test("partial saves remain incomplete, zero is valid and existing private keys stay intact", async () => {
  vi.stubEnv("VITE_PREVIEW_ISOLATED", "1");
  const id = "wage-test";
  const empty = emptyRateCard(id);
  expect(missingWageFields(empty)).toEqual(["Loaded CPM", "Empty CPM"]);
  useRateCardMock.getState().upsert(id, { rates: { detention: "18.50" } });
  const values = new FormData();
  values.set("loadedCpm", "0.550");
  let card = await saveOnboardingWages(empty, values, "test-admin");
  expect(card.rates).toEqual({ loadedCpm: "0.550", detention: "18.50" });
  expect(missingWageFields(card)).toEqual(["Empty CPM"]);
  values.set("emptyCpm", "0");
  card = await saveOnboardingWages(card, values, "test-admin");
  expect(card.rates).toEqual({ loadedCpm: "0.550", emptyCpm: "0", detention: "18.50" });
  expect(card.payMethod).toBe("");
  expect(missingWageFields(await getOnboardingWages(id))).toEqual([]);
  values.set("stopCount", "0");
  values.set("payMethod", "per_mile");
  card = await saveOnboardingWages(card, values, "test-admin");
  expect(missingWageFields(await getOnboardingWages(id))).toEqual([]);
  values.set("stopCount", "1.5");
  await expect(saveOnboardingWages(card, values, "test-admin")).rejects.toThrow("whole number");
  expect((await getOnboardingWages(id)).rates.stopCount).toBe("0");
  values.set("stopCount", "");
  card = await saveOnboardingWages(card, values, "test-admin");
  expect(missingWageFields(card)).toEqual([]);
});
