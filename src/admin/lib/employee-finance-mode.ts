/**
 * Employee finance backend mode.
 *
 * Production: Directory uses the live Admin Team roster + `hrFinance` cloud
 * slice (masked banking / salary payments). Synthetic MOCK chrome is opt-in
 * only — never replaces live employees.
 *
 * Secure IBAN vault (full account refs in dedicated tables) remains flag-gated
 * until migration is owner-approved. Live mode never persists full IBAN —
 * only last4 + institution in app_state.
 */
import { isPreviewIsolated } from "@/lib/preview-isolated";

export type EmployeeFinanceMode = "mock" | "secure" | "live";

/** Explicit opt-in for secure banking vault. Preview-isolated builds stay on mock. */
export function getEmployeeFinanceMode(): EmployeeFinanceMode {
  if (isPreviewIsolated()) return "mock";
  if (import.meta.env.VITE_HR_FINANCE_SECURE === "1") return "secure";
  // Default: live Team roster (Admin Lovable cloud via app_state).
  return "live";
}

/**
 * Synthetic MOCK employees + amber banners — opt-in only.
 * Never auto-enabled for production or normal local/dev builds.
 * Set VITE_SHOW_FINANCE_MOCK=1 or preview-isolated to exercise mock chrome.
 */
export function shouldShowFinanceMockUi(): boolean {
  if (isPreviewIsolated()) return true;
  if (import.meta.env.VITE_SHOW_FINANCE_MOCK === "1") return true;
  return false;
}

export function employeeFinanceModeLabel(mode: EmployeeFinanceMode = getEmployeeFinanceMode()): string {
  if (mode === "secure") return "Secure backend (Admin tables + audited RPCs)";
  if (mode === "live") return "Live Team + finance (Admin cloud, masked banking)";
  return "Mock session only — banking not persisted";
}
