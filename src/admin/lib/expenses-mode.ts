/**
 * Expenses backend mode.
 * Default: browser store (`hr-expenses-v1`) also synced under `app_state.data.hrFinance`
 * (no dedicated SQL tables). Secure cloud tables only when migration applied AND
 * VITE_HR_EXPENSES_SECURE=1.
 */
import { isPreviewIsolated } from "@/lib/preview-isolated";

export type ExpensesMode = "local" | "secure";

export function getExpensesMode(): ExpensesMode {
  if (isPreviewIsolated()) return "local";
  if (import.meta.env.VITE_HR_EXPENSES_SECURE === "1") return "secure";
  return "local";
}

/** Short user-facing label — no migration / PR jargon. */
export function expensesModeLabel(mode: ExpensesMode = getExpensesMode()): string {
  return mode === "secure" ? "Cloud expenses (secure tables)" : "Cloud via Admin app_state";
}

/** Local mirror key — cloud copy lives under HR_SYNC_KEYS `hrFinance`, not this string. */
export const HR_EXPENSES_STORAGE_KEY = "hr-expenses-v1";
