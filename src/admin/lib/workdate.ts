import { create } from "zustand";
import { todayStr } from "@/admin/components/hr/common";

/**
 * Shared working date across Overview → Attendance → My HR Today → Performance.
 * Session-only UI state — never synced to cloud.
 */
export const useWorkDate = create<{ date: string; setDate: (d: string) => void }>()((set) => ({
  date: todayStr(),
  setDate: (date) => set({ date }),
}));
