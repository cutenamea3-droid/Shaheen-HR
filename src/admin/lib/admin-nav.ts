import { create } from "zustand";

/** Day-status focus for Attendance list (UI filter only). */
export type AttFocus = "all" | "active" | "leave" | "inactive" | "missing" | "review";

/**
 * Tiny UI nav bridge so Overview / My HR Today chips can open other Admin tabs.
 * Not business data — never synced to Supabase.
 */
export const useAdminNav = create<{
  tabRequest: string | null;
  attFocus: AttFocus;
  /** Directory side-card focus (employee id). Cleared after Directory consumes it. */
  focusEmployeeId: string | null;
  requestAttendance: (focus?: AttFocus) => void;
  requestTab: (tab: string, focus?: AttFocus) => void;
  /** Open Employee Directory with a specific employee side card selected. */
  requestEmployeeCard: (employeeId: string) => void;
  clearTabRequest: () => void;
  clearFocusEmployee: () => void;
  setAttFocus: (f: AttFocus) => void;
}>((set) => ({
  tabRequest: null,
  attFocus: "all",
  focusEmployeeId: null,
  requestAttendance: (focus = "all") => set({ tabRequest: "attendance", attFocus: focus }),
  requestTab: (tab, focus) =>
    set((s) => ({
      tabRequest: tab,
      attFocus: focus ?? s.attFocus,
    })),
  requestEmployeeCard: (employeeId) =>
    set({
      tabRequest: "directory",
      focusEmployeeId: employeeId,
    }),
  clearTabRequest: () => set({ tabRequest: null }),
  clearFocusEmployee: () => set({ focusEmployeeId: null }),
  setAttFocus: (attFocus) => set({ attFocus }),
}));
