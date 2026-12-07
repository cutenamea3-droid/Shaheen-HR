/**
 * Shared Admin date helpers + keyboard shortcuts for daily HR tabs.
 * UI-only — never synced.
 */
import { useEffect } from "react";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

/** Local calendar day YYYY-MM-DD (avoids UTC shift from toISOString). */
export function todayIsoLocal(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Shift an ISO date by N calendar days using local wall time. */
export function shiftIsoDay(iso: string, days: number): string {
  const raw = asText(iso).trim();
  const d = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(d.getTime())) return raw;
  d.setDate(d.getDate() + days);
  return todayIsoLocal(d);
}

export function previousIsoDay(iso: string): string {
  return shiftIsoDay(iso, -1);
}

export function shiftYearMonth(ym: string, deltaMonths: number): string {
  const m = /^(\d{4})-(\d{2})$/.exec(asText(ym).trim());
  if (!m) return asText(ym).trim();
  const d = new Date(Number(m[1]), Number(m[2]) - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (target.isContentEditable) return true;
  return false;
}

type HotkeyOpts = {
  date: string;
  setDate: (next: string) => void;
  enabled?: boolean;
  /** Ctrl/Cmd+E */
  onExport?: () => void;
  /** Ctrl/Cmd+S */
  onSave?: () => void;
};

/**
 * Alt+Y yesterday · Alt+T today · Alt+←/→ day step.
 * Ctrl/Cmd+E export · Ctrl/Cmd+S save (when callbacks provided).
 * Skips date nav while typing in fields; save/export still work outside inputs.
 */
export function useAdminDateHotkeys(opts: HotkeyOpts) {
  const { date, setDate, enabled = true, onExport, onSave } = opts;

  useEffect(() => {
    if (!enabled) return;

    const onKey = (e: KeyboardEvent) => {
      const typing = isTypingTarget(e.target);
      const mod = e.ctrlKey || e.metaKey;

      if (mod && !e.altKey && !typing) {
        const key = e.key.toLowerCase();
        if (key === "e" && onExport) {
          e.preventDefault();
          onExport();
          return;
        }
        if (key === "s" && onSave) {
          e.preventDefault();
          onSave();
          return;
        }
      }

      if (typing || !e.altKey || e.ctrlKey || e.metaKey) return;

      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key === "y") {
        e.preventDefault();
        setDate(shiftIsoDay(date, -1));
        return;
      }
      if (key === "t") {
        e.preventDefault();
        setDate(todayIsoLocal());
        return;
      }
      if (key === "ArrowLeft") {
        e.preventDefault();
        setDate(shiftIsoDay(date, -1));
        return;
      }
      if (key === "ArrowRight") {
        e.preventDefault();
        setDate(shiftIsoDay(date, 1));
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [date, setDate, enabled, onExport, onSave]);
}
