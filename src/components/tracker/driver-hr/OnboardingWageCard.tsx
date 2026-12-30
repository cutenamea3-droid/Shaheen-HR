import { useEffect, useState, type FormEvent } from "react";
import { Lock } from "lucide-react";
import { useOptionalPortalAccount } from "@/components/tracker/LockGate";
import { useViewMode } from "@/lib/viewmode";
import {
  getOnboardingWages,
  saveOnboardingWages,
  subscribeRateCardMock,
} from "@/lib/driver-hr/rate-card-api";
import { getOnboardingWageMode } from "@/lib/driver-hr/rate-card-mode";
import { RATE_PAY_METHOD_OPTIONS, type DriverRateCard } from "@/lib/driver-hr/rate-card-types";
import { missingWageFields, WAGE_RATE_FIELDS } from "@/lib/driver-hr/required-wages";

type WageCardResult = DriverRateCard | "error";

export function useOnboardingWageCards(ids: Set<string>, canView: boolean) {
  const [cards, setCards] = useState<Map<string, WageCardResult>>(() => new Map());
  useEffect(() => {
    if (!canView || !ids.size) return;
    let request = 0;
    async function reload() {
      const current = ++request;
      const entries = await Promise.all(
        [...ids].map(async (id) => {
          const card = await getOnboardingWages(id).catch(() => "error" as const);
          return [id, card] as const;
        }),
      );
      if (current === request) setCards(new Map(entries));
    }
    void reload();
    const unsubscribe = subscribeRateCardMock(() => void reload());
    return () => {
      request++;
      unsubscribe();
    };
  }, [ids, canView]);
  return canView ? cards : undefined;
}

export function wageCardIssue(card: WageCardResult | undefined): string | undefined {
  if (card === "error") return "Wage details unavailable";
  if (card && missingWageFields(card).length) return "Wage details incomplete";
  return undefined;
}

export function OnboardingWageCard({ card }: { card: WageCardResult | undefined }) {
  const account = useOptionalPortalAccount()?.account;
  const view = useViewMode();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  if (account?.role !== "admin") {
    return (
      <section className="tracker-profile-section px-4 py-3 text-sm text-muted-foreground">
        <Lock className="mr-2 inline size-4" aria-hidden /> Rate Card · Admin only
      </section>
    );
  }
  if (!card || card === "error") {
    return (
      <section className="tracker-profile-section">
        <h3 className="tracker-profile-section-h">Rate Card</h3>
        <p className="p-4 text-sm" role="status">
          {card === "error"
            ? "Wage details could not be loaded. Reopen Driver Cards to retry."
            : "Loading wage details…"}
        </p>
      </section>
    );
  }
  const missing = missingWageFields(card);
  const actor = account.email ?? "portal";
  async function save(event: FormEvent<HTMLFormElement>, previous: DriverRateCard) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setSaving(true);
    setMessage("");
    setError(false);
    try {
      const saved = await saveOnboardingWages(previous, values, actor);
      const remaining = missingWageFields(saved);
      setMessage(
        remaining.length
          ? "Saved. Missing " + remaining.join(", ") + "."
          : "Saved. Wage details are complete.",
      );
    } catch (failure) {
      setError(true);
      setMessage(failure instanceof Error ? failure.message : "Wage details could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="tracker-profile-section">
      <h3 className="tracker-profile-section-h">Rate Card</h3>
      <form className="space-y-3 p-4" onSubmit={(event) => void save(event, card)}>
        <p
          className={missing.length ? "text-sm font-bold text-danger" : "text-sm font-bold text-ok"}
        >
          {missing.length ? "Incomplete · Missing " + missing.join(", ") : "Wage details complete"}
        </p>
        <p className="text-xs text-muted-foreground">
          Only Loaded CPM and Empty CPM are required for a complete rate card.
          You can save a partial card and leave the other fields blank. Enter 0 for a zero rate.
          {getOnboardingWageMode() === "mock" && " Session-only preview."}
        </p>
        <fieldset disabled={view || saving} className="grid gap-3 sm:grid-cols-2">
          {WAGE_RATE_FIELDS.map(({ key, label }) => (
            <label key={key} className="text-sm font-semibold">
              {label}
              <input
                name={key}
                inputMode={key === "stopCount" ? "numeric" : "decimal"}
                defaultValue={card.rates?.[key] ?? ""}
                placeholder="—"
                className="mt-1 block w-full rounded-lg border bg-card px-3 py-2"
              />
            </label>
          ))}
          <label className="text-sm font-semibold">
            Pay Method
            <select
              name="payMethod"
              defaultValue={card.payMethod}
              className="mt-1 block w-full rounded-lg border bg-card px-3 py-2"
            >
              {RATE_PAY_METHOD_OPTIONS.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </fieldset>
        {!view && (
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg border bg-card px-3 py-2 text-sm font-bold"
          >
            {saving ? "Saving…" : "Save wage details"}
          </button>
        )}
        {message && (
          <p
            role={error ? "alert" : "status"}
            className={error ? "text-sm text-danger" : "text-sm"}
          >
            {message}
          </p>
        )}
      </form>
    </section>
  );
}
