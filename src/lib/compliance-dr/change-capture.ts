/**
 * Durable change-capture outbox (client side) + hooks for server-side continuous DR.
 * Confirmed backup only after durable local confirm; server WAL is approval-gated.
 */

import { DR_CHANGE_CAPTURE_KEY } from "./types";

export type DrChangeEntry = {
  id: string;
  at: string;
  sourceId: string;
  kind: "section-edit" | "backup-attempt" | "restore-attempt" | "manual";
  detail?: string;
  /** True once a Complete Backup successfully included this entry. */
  backedUp: boolean;
};

const MAX_ENTRIES = 2_000;

function readRaw(): DrChangeEntry[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(DR_CHANGE_CAPTURE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as DrChangeEntry[]) : [];
  } catch {
    return [];
  }
}

function writeRaw(entries: DrChangeEntry[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(DR_CHANGE_CAPTURE_KEY, JSON.stringify(entries.slice(-MAX_ENTRIES)));
  } catch {
    /* ignore quota */
  }
}

export function recordChangeCapture(input: {
  sourceId: string;
  kind: DrChangeEntry["kind"];
  detail?: string;
}): DrChangeEntry {
  const entry: DrChangeEntry = {
    id: `chg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    sourceId: input.sourceId,
    kind: input.kind,
    backedUp: false,
    ...(input.detail !== undefined ? { detail: input.detail } : {}),
  };
  const next = [...readRaw(), entry];
  writeRaw(next);
  return entry;
}

export function listChangeCapture(): DrChangeEntry[] {
  return readRaw();
}

export function pendingChangeCapture(): DrChangeEntry[] {
  return readRaw().filter((e) => !e.backedUp);
}

/** Mark all current pending entries as included in a successful Complete Backup. */
export function confirmChangeCaptureBackedUp(uptoIso?: string): number {
  const cut = uptoIso ? Date.parse(uptoIso) : Date.now();
  let n = 0;
  const next = readRaw().map((e) => {
    if (!e.backedUp && Date.parse(e.at) <= cut) {
      n += 1;
      return { ...e, backedUp: true };
    }
    return e;
  });
  writeRaw(next);
  return n;
}

export function readChangeCaptureForArchive(): { entries: DrChangeEntry[]; note: string } {
  const entries = readRaw();
  const pending = entries.filter((e) => !e.backedUp).length;
  return {
    entries,
    note: `Local durable outbox (${entries.length} entries, ${pending} pending). Server-side WAL / edge snapshot is approval-gated — see SETUP-OFFSITE.md.`,
  };
}
