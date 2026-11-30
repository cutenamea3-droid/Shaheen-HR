/**
 * Live employee finance store — Admin Lovable Cloud via `app_state.data.hrFinance`
 * (+ local persist for Preview / offline). Masked banking only; full account refs
 * stay in session memory for reveal and are never written to disk or cloud.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type {
  BankingAccountMasked,
  EmployeeDirectoryMeta,
  EmploymentStatus,
  SalaryPaymentEvent,
  SalaryPaymentRecord,
  SalaryPaymentStatus,
} from "./employee-finance-types";
import { isValidPkIban, normalizePkIban, pkIbanLast4 } from "./pk-iban";
import { applyPartialPayment, assertWholePkr, derivePaymentStatus } from "./salary-payments";

export const HR_FINANCE_LIVE_STORAGE_KEY = "hr-finance-live-v1";

const uid = () => Math.random().toString(36).slice(2, 10);
const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

type LiveState = {
  mode: "live";
  persistenceBlocked: false;
  meta: Record<string, EmployeeDirectoryMeta>;
  banking: BankingAccountMasked[];
  payments: SalaryPaymentRecord[];
  events: SalaryPaymentEvent[];
  /** Session-only — not persisted. */
  revealAccountIds: Set<string>;
  revealedPlaintext: Record<string, string>;

  ensureMeta: (employeeId: string) => void;
  setStatus: (
    employeeId: string,
    status: EmploymentStatus,
    confirmDeactivate?: boolean,
  ) => { ok: boolean; error?: string };
  setJoiningDate: (employeeId: string, joiningDate: string) => { ok: boolean; error?: string };
  setDesignation: (employeeId: string, designation: string) => { ok: boolean; error?: string };
  currentBanking: (employeeId: string) => BankingAccountMasked | undefined;
  bankingHistory: (employeeId: string) => BankingAccountMasked[];
  addBankingChange: (input: {
    employeeId: string;
    institutionId: string;
    otherLabel?: string;
    accountTitle: string;
    accountRef: string;
    isIban: boolean;
    effectiveFrom: string;
    note?: string;
  }) => { ok: boolean; error?: string };
  toggleReveal: (accountId: string) => void;
  revealAccount: (accountId: string) => { ok: true; data: string } | { ok: false; error: string };
  isRevealed: (accountId: string) => boolean;
  getRevealedPlaintext: (accountId: string) => string | undefined;

  paymentsForMonth: (month: string) => SalaryPaymentRecord[];
  paymentEvents: (paymentId: string) => SalaryPaymentEvent[];
  upsertPaymentDue: (employeeId: string, month: string, amountDuePkr: number) => { ok: boolean; error?: string };
  recordPayment: (paymentId: string, addPkr: number, paidOn: string) => { ok: boolean; error?: string };
  setPaymentStatus: (paymentId: string, status: SalaryPaymentStatus) => { ok: boolean; error?: string };
  /** Test / restore helper — clears live finance (never touches attendance). */
  resetLive: () => void;
  /** Apply healed cloud/local blob slice (masked banking only). */
  applyBlobSlice: (slice: {
    meta?: Record<string, EmployeeDirectoryMeta>;
    banking?: BankingAccountMasked[];
    payments?: SalaryPaymentRecord[];
    events?: SalaryPaymentEvent[];
  }) => void;
};

function emptyMeta(employeeId: string): EmployeeDirectoryMeta {
  return {
    employeeId,
    status: "active",
    joiningDate: null,
    designation: null,
    deactivatedAt: null,
    reactivatedAt: null,
  };
}

export const useEmployeeFinanceLive = create<LiveState>()(
  persist(
    (set, get) => ({
      mode: "live",
      persistenceBlocked: false,
      meta: {},
      banking: [],
      payments: [],
      events: [],
      revealAccountIds: new Set(),
      revealedPlaintext: {},

      ensureMeta: (employeeId) => {
        const meta =
          get().meta && typeof get().meta === "object" && !Array.isArray(get().meta) ? get().meta : {};
        if (meta[employeeId]) return;
        set((s) => {
          const prev = s.meta && typeof s.meta === "object" && !Array.isArray(s.meta) ? s.meta : {};
          return { meta: { ...prev, [employeeId]: emptyMeta(employeeId) } };
        });
      },

      setStatus: (employeeId, status, confirmDeactivate = false) => {
        get().ensureMeta(employeeId);
        const meta =
          get().meta && typeof get().meta === "object" && !Array.isArray(get().meta) ? get().meta : {};
        const cur = meta[employeeId]!;
        if (status === "inactive" && cur.status !== "inactive" && !confirmDeactivate) {
          return { ok: false, error: "Confirm deactivation required" };
        }
        const today = new Date().toISOString().slice(0, 10);
        set((s) => {
          const prev = s.meta && typeof s.meta === "object" && !Array.isArray(s.meta) ? s.meta : {};
          return {
            meta: {
              ...prev,
              [employeeId]: {
                ...cur,
                status,
                deactivatedAt: status === "inactive" ? today : cur.deactivatedAt,
                reactivatedAt: status === "active" && cur.status === "inactive" ? today : cur.reactivatedAt,
              },
            },
          };
        });
        return { ok: true };
      },

      setJoiningDate: (employeeId, joiningDate) => {
        get().ensureMeta(employeeId);
        const date = asText(joiningDate).slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "Joining date must be YYYY-MM-DD" };
        set((s) => {
          const prev = s.meta && typeof s.meta === "object" && !Array.isArray(s.meta) ? s.meta : {};
          return { meta: { ...prev, [employeeId]: { ...prev[employeeId]!, joiningDate: date } } };
        });
        return { ok: true };
      },

      setDesignation: (employeeId, designation) => {
        get().ensureMeta(employeeId);
        const label = asText(designation).trim();
        set((s) => {
          const prev = s.meta && typeof s.meta === "object" && !Array.isArray(s.meta) ? s.meta : {};
          return {
            meta: { ...prev, [employeeId]: { ...prev[employeeId]!, designation: label || null } },
          };
        });
        return { ok: true };
      },

      currentBanking: (employeeId) => {
        const banking = Array.isArray(get().banking) ? get().banking : [];
        const asEff = (v: unknown) => asText(v);
        return banking
          .filter((b) => b.employeeId === employeeId && !b.supersededAt)
          .sort((a, b) => asEff(b.effectiveFrom).localeCompare(asEff(a.effectiveFrom)))[0];
      },

      bankingHistory: (employeeId) => {
        const banking = Array.isArray(get().banking) ? get().banking : [];
        const asEff = (v: unknown) => asText(v);
        return banking
          .filter((b) => b.employeeId === employeeId)
          .sort((a, b) => asEff(b.effectiveFrom).localeCompare(asEff(a.effectiveFrom)));
      },

      addBankingChange: (input) => {
        const title = asText(input.accountTitle).trim();
        const ref = input.isIban
          ? normalizePkIban(input.accountRef)
          : asText(input.accountRef).trim();
        if (!title) return { ok: false, error: "Account title required" };
        if (!ref) return { ok: false, error: "Account / IBAN required" };
        if (input.isIban && !isValidPkIban(ref)) return { ok: false, error: "Invalid Pakistan IBAN" };
        const otherLabel = asText(input.otherLabel).trim();
        if (input.institutionId === "other" && !otherLabel) {
          return { ok: false, error: "Label required for Other institution" };
        }
        const note = asText(input.note).trim();
        const today = input.effectiveFrom || new Date().toISOString().slice(0, 10);
        const id = uid();
        const last4 = input.isIban ? pkIbanLast4(ref) : ref.slice(-4) || "????";
        const masked: BankingAccountMasked = {
          id,
          employeeId: input.employeeId,
          institutionId: input.institutionId,
          ...(otherLabel ? { otherLabel } : {}),
          accountTitle: title,
          accountLast4: last4,
          isIban: input.isIban,
          effectiveFrom: today,
          supersededAt: null,
          note,
        };
        set((s) => {
          const banking = Array.isArray(s.banking) ? s.banking : [];
          const plain =
            s.revealedPlaintext && typeof s.revealedPlaintext === "object" ? s.revealedPlaintext : {};
          return {
            banking: [
              ...banking.map((b) =>
                b.employeeId === input.employeeId && !b.supersededAt
                  ? { ...b, supersededAt: today }
                  : b,
              ),
              masked,
            ],
            // Session plaintext for reveal — not in partialize.
            revealedPlaintext: { ...plain, [id]: ref },
          };
        });
        return { ok: true };
      },

      toggleReveal: (accountId) => {
        const revealed =
          get().revealAccountIds instanceof Set ? get().revealAccountIds : new Set<string>();
        if (revealed.has(accountId)) {
          set((st) => {
            const next = new Set(st.revealAccountIds instanceof Set ? st.revealAccountIds : []);
            next.delete(accountId);
            return { revealAccountIds: next };
          });
          return;
        }
        const plain = get().getRevealedPlaintext(accountId);
        if (!plain) return;
        set((st) => {
          const next = new Set(st.revealAccountIds instanceof Set ? st.revealAccountIds : []);
          next.add(accountId);
          return { revealAccountIds: next };
        });
      },

      revealAccount: (accountId) => {
        const plain = get().getRevealedPlaintext(accountId);
        if (!plain) {
          return {
            ok: false,
            error: "Full account is only available until this browser session ends (masked cloud copy).",
          };
        }
        set((st) => {
          const next = new Set(st.revealAccountIds instanceof Set ? st.revealAccountIds : []);
          next.add(accountId);
          return { revealAccountIds: next };
        });
        return { ok: true, data: plain };
      },

      isRevealed: (accountId) => {
        const revealed =
          get().revealAccountIds instanceof Set ? get().revealAccountIds : new Set<string>();
        return revealed.has(accountId);
      },

      getRevealedPlaintext: (accountId) => {
        const plain =
          get().revealedPlaintext && typeof get().revealedPlaintext === "object"
            ? get().revealedPlaintext
            : {};
        const v = plain[accountId];
        return v ? asText(v) : undefined;
      },

      paymentsForMonth: (month) => {
        const payments = Array.isArray(get().payments) ? get().payments : [];
        return payments.filter((p) => p.month === month);
      },

      paymentEvents: (paymentId) => {
        const events = Array.isArray(get().events) ? get().events : [];
        return events
          .filter((e) => e.paymentId === paymentId)
          .sort((a, b) => b.createdAt - a.createdAt);
      },

      upsertPaymentDue: (employeeId, month, amountDuePkr) => {
        try {
          const due = assertWholePkr(amountDuePkr);
          const payments = Array.isArray(get().payments) ? get().payments : [];
          const existing = payments.find((p) => p.employeeId === employeeId && p.month === month);
          const bank = get().currentBanking(employeeId);
          if (existing) {
            set((s) => {
              const list = Array.isArray(s.payments) ? s.payments : [];
              const events = Array.isArray(s.events) ? s.events : [];
              return {
                payments: list.map((p) =>
                  p.id === existing.id
                    ? {
                        ...p,
                        amountDuePkr: due,
                        status: derivePaymentStatus(due, p.amountPaidPkr, p.status === "on_hold"),
                        bankingAccountId: p.bankingAccountId ?? bank?.id ?? null,
                        updatedAt: Date.now(),
                      }
                    : p,
                ),
                events: [
                  {
                    id: uid(),
                    paymentId: existing.id,
                    eventType: "due_set" as const,
                    amountPkr: due,
                    statusAfter: derivePaymentStatus(due, existing.amountPaidPkr, existing.status === "on_hold"),
                    note: "due updated",
                    createdAt: Date.now(),
                  },
                  ...events,
                ],
              };
            });
            return { ok: true };
          }
          const row: SalaryPaymentRecord = {
            id: uid(),
            employeeId,
            month,
            amountDuePkr: due,
            amountPaidPkr: 0,
            status: "unpaid",
            bankingAccountId: bank?.id ?? null,
            paidOn: null,
            note: "",
            updatedAt: Date.now(),
          };
          set((s) => {
            const list = Array.isArray(s.payments) ? s.payments : [];
            const events = Array.isArray(s.events) ? s.events : [];
            return {
              payments: [...list, row],
              events: [
                {
                  id: uid(),
                  paymentId: row.id,
                  eventType: "due_set" as const,
                  amountPkr: due,
                  statusAfter: "unpaid",
                  note: "due set",
                  createdAt: Date.now(),
                },
                ...events,
              ],
            };
          });
          return { ok: true };
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : "Invalid due" };
        }
      },

      recordPayment: (paymentId, addPkr, paidOn) => {
        try {
          const payments = Array.isArray(get().payments) ? get().payments : [];
          const row = payments.find((p) => p.id === paymentId);
          if (!row) return { ok: false, error: "Payment row not found" };
          const next = applyPartialPayment(row, addPkr, paidOn);
          set((s) => {
            const list = Array.isArray(s.payments) ? s.payments : [];
            const events = Array.isArray(s.events) ? s.events : [];
            return {
              payments: list.map((p) => (p.id === paymentId ? next : p)),
              events: [
                {
                  id: uid(),
                  paymentId,
                  eventType: "partial_pay" as const,
                  amountPkr: assertWholePkr(addPkr),
                  statusAfter: next.status,
                  note: "payment recorded",
                  createdAt: Date.now(),
                },
                ...events,
              ],
            };
          });
          return { ok: true };
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : "Invalid payment" };
        }
      },

      setPaymentStatus: (paymentId, status) => {
        const list = Array.isArray(get().payments) ? get().payments : [];
        if (!list.some((p) => p.id === paymentId)) return { ok: false, error: "Payment row not found" };
        set((s) => {
          const payments = (Array.isArray(s.payments) ? s.payments : []).map((p) => {
            if (p.id !== paymentId) return p;
            if (status === "on_hold") return { ...p, status, updatedAt: Date.now() };
            return {
              ...p,
              status: derivePaymentStatus(p.amountDuePkr, p.amountPaidPkr, false),
              updatedAt: Date.now(),
            };
          });
          const after = payments.find((p) => p.id === paymentId);
          const events = Array.isArray(s.events) ? s.events : [];
          return {
            payments,
            events: [
              {
                id: uid(),
                paymentId,
                eventType: "status_change" as const,
                amountPkr: null,
                statusAfter: after?.status ?? status,
                note: "status change",
                createdAt: Date.now(),
              },
              ...events,
            ],
          };
        });
        return { ok: true };
      },

      resetLive: () =>
        set({
          meta: {},
          banking: [],
          payments: [],
          events: [],
          revealAccountIds: new Set(),
          revealedPlaintext: {},
        }),

      applyBlobSlice: (slice) =>
        set((s) => ({
          meta: slice.meta ?? s.meta,
          banking: Array.isArray(slice.banking) ? slice.banking : s.banking,
          payments: Array.isArray(slice.payments) ? slice.payments : s.payments,
          events: Array.isArray(slice.events) ? slice.events : s.events,
        })),
    }),
    {
      name: HR_FINANCE_LIVE_STORAGE_KEY,
      partialize: (s) => ({
        meta: s.meta,
        banking: s.banking,
        payments: s.payments,
        events: s.events,
        // intentionally omit revealAccountIds / revealedPlaintext
      }),
      merge: (persisted, current) => {
        const raw =
          persisted && typeof persisted === "object" && !Array.isArray(persisted)
            ? (persisted as Partial<LiveState>)
            : {};
        return {
          ...current,
          ...raw,
          mode: "live",
          persistenceBlocked: false,
          meta: raw.meta && typeof raw.meta === "object" && !Array.isArray(raw.meta) ? raw.meta : current.meta,
          banking: Array.isArray(raw.banking) ? raw.banking : current.banking,
          payments: Array.isArray(raw.payments) ? raw.payments : current.payments,
          events: Array.isArray(raw.events) ? raw.events : current.events,
          revealAccountIds: new Set(),
          revealedPlaintext: {},
        };
      },
    },
  ),
);

/** Live finance uses dedicated local key + hrFinance cloud key — never full IBAN. */
export function employeeFinanceLivePersistenceGuard(): {
  usesLocalStorage: true;
  storageKey: string;
  syncKey: "hrFinance";
  storesFullIban: false;
} {
  return {
    usesLocalStorage: true,
    storageKey: HR_FINANCE_LIVE_STORAGE_KEY,
    syncKey: "hrFinance",
    storesFullIban: false,
  };
}
