/**
 * Manual Bonus entries — separate from OT and Additional Days.
 * Persists locally + syncs via `app_state.data.hrFinance`.
 */

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { assertWholePkr } from "./salary-payments";

export const HR_BONUS_STORAGE_KEY = "hr-bonuses-v1";

export type BonusRecord = {
  id: string;
  employeeId: string;
  month: string;
  amountPkr: number;
  note: string;
  updatedAt: number;
};

const uid = () => Math.random().toString(36).slice(2, 10);

type BonusState = {
  bonuses: BonusRecord[];
  forMonth: (month: string) => BonusRecord[];
  upsertBonus: (employeeId: string, month: string, amountPkr: number, note?: string) => { ok: boolean; error?: string };
  clearBonus: (employeeId: string, month: string) => void;
  resetBonuses: () => void;
};

export const useBonusStore = create<BonusState>()(
  persist(
    (set, get) => ({
      bonuses: [],

      forMonth: (month) => {
        const list = Array.isArray(get().bonuses) ? get().bonuses : [];
        return list.filter((b) => b.month === month);
      },

      upsertBonus: (employeeId, month, amountPkr, note = "") => {
        try {
          const amount = assertWholePkr(amountPkr);
          if (amount < 0) return { ok: false, error: "Bonus must be non-negative whole PKR" };
          const noteText =
            note == null ? "" : typeof note === "string" ? note.trim() : String(note).trim();
          const list = Array.isArray(get().bonuses) ? get().bonuses : [];
          const existing = list.find((b) => b.employeeId === employeeId && b.month === month);
          if (existing) {
            set({
              bonuses: list.map((b) =>
                b.id === existing.id
                  ? { ...b, amountPkr: amount, note: noteText, updatedAt: Date.now() }
                  : b,
              ),
            });
          } else {
            set({
              bonuses: [
                ...list,
                {
                  id: uid(),
                  employeeId,
                  month,
                  amountPkr: amount,
                  note: noteText,
                  updatedAt: Date.now(),
                },
              ],
            });
          }
          return { ok: true };
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : "Invalid bonus" };
        }
      },

      clearBonus: (employeeId, month) =>
        set((s) => {
          const list = Array.isArray(s.bonuses) ? s.bonuses : [];
          return {
            bonuses: list.filter((b) => !(b.employeeId === employeeId && b.month === month)),
          };
        }),

      resetBonuses: () => set({ bonuses: [] }),
    }),
    {
      name: HR_BONUS_STORAGE_KEY,
      partialize: (s) => ({ bonuses: s.bonuses }),
      merge: (persisted, current) => {
        const raw =
          persisted && typeof persisted === "object" && !Array.isArray(persisted)
            ? (persisted as Partial<BonusState>)
            : {};
        return {
          ...current,
          bonuses: Array.isArray(raw.bonuses) ? raw.bonuses : current.bonuses,
        };
      },
    },
  ),
);

export function bonusPersistenceGuard(): {
  usesLocalStorage: true;
  syncKeysSafe: true;
  syncKey: "hrFinance";
} {
  return { usesLocalStorage: true, syncKeysSafe: true, syncKey: "hrFinance" };
}
