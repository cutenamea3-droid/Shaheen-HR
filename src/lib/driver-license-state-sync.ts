import {
  hasCaliforniaLicenseFormat,
  normalizeDriverLicenseNumber,
  normalizeLicenseState,
} from "./driver-license-state";
import { CDL_COL, SECTIONS, cellsOf, rowsOf, type AppData, type Row } from "./sections";

const stateColumns = SECTIONS.flatMap(({ id, types }) => {
  const col = types.indexOf("state");
  return col === -1 ? [] : [{ id, col }];
});

type Evidence = { states: Set<string>; licenses: Set<string> };
type Resolution = { state: string; review: boolean };

function collectEvidence(data: AppData, driverId?: string): Map<string, Evidence> {
  const evidence = new Map<string, Evidence>();
  for (const def of SECTIONS) {
    const stateCol = def.types.indexOf("state");
    const cdlCol = CDL_COL[def.id];
    if (stateCol < 0 && cdlCol === undefined) continue;
    for (const row of rowsOf(data.sections[def.id])) {
      if (!row?.driverId || (driverId && row.driverId !== driverId)) continue;
      const found = evidence.get(row.driverId) ?? { states: new Set<string>(), licenses: new Set<string>() };
      const cells = cellsOf(row);
      const rawState = (cells[stateCol] ?? "").trim();
      const license = cdlCol === undefined ? "" : normalizeDriverLicenseNumber(cells[cdlCol] ?? "");
      if (rawState) found.states.add(rawState);
      if (license) found.licenses.add(license);
      evidence.set(row.driverId, found);
    }
  }
  return evidence;
}

function resolve({ states, licenses }: Evidence): Resolution {
  if (!states.size) return { state: "", review: false };
  const codes = new Set([...states].map(normalizeLicenseState));
  if (codes.has("")) return { state: "", review: true };
  if (codes.has("CA") && !licenses.size) return { state: "", review: true };
  if (codes.has("CA") && [...licenses].some((number) => !hasCaliforniaLicenseFormat(number))) {
    // Only eliminate CA when the saved copies agree on the number and already name one alternative.
    if (licenses.size !== 1 || codes.size !== 2) return { state: "", review: true };
    codes.delete("CA");
  }
  if (codes.size !== 1) return { state: "", review: true };
  return { state: [...codes][0]!, review: false };
}

function applyResolutions(data: AppData, resolutions: Map<string, Resolution>) {
  const sections = { ...data.sections };
  const changed: string[] = [];
  for (const { id, col } of stateColumns) {
    const section = sections[id];
    if (!section || !Array.isArray(section.rows)) continue;
    let touched = false;
    const rows = section.rows.map((row) => {
      const resolution = resolutions.get(row?.driverId);
      if (!resolution) return row;
      const cells = cellsOf(row);
      const oldState = cells[col] ?? "";
      if (resolution.review) {
        if (row.licenseStateNeedsReview === true) return row;
        touched = true;
        return { ...row, licenseStateNeedsReview: true as const };
      }
      if (!row.licenseStateNeedsReview && oldState === resolution.state) return row;
      touched = true;
      if (oldState !== resolution.state) {
        while (cells.length <= col) cells.push("");
        cells[col] = resolution.state;
      }
      const next = { ...row, cells };
      delete next.licenseStateNeedsReview;
      return next;
    });
    if (touched) {
      sections[id] = { ...section, rows };
      changed.push(id);
    }
  }
  return { data: changed.length ? { ...data, sections } : data, changed };
}

export function reconcileDriverLicenseStates(data: AppData, driverId?: string) {
  return applyResolutions(data, new Map([...collectEvidence(data, driverId)].map(([id, item]) => [id, resolve(item)])));
}

export function saveDriverLicenseState(data: AppData, driverId: string, state: string): AppData {
  return applyResolutions(data, new Map([[driverId, { state, review: false }]])).data;
}

export function driverLicenseNumbers(data: AppData, driverId: string): string[] {
  return [...(collectEvidence(data, driverId).get(driverId)?.licenses ?? [])];
}

export function driverLicenseStateForEdit(data: AppData, driverId: string): string {
  const evidence = collectEvidence(data, driverId).get(driverId);
  return evidence ? resolve(evidence).state : "";
}

export function displayDriverLicenseState(info?: Row, dmv?: Row, inactive?: Row): string {
  if ([info, dmv, inactive].some((row) => row?.licenseStateNeedsReview === true)) return "State needs review";
  return normalizeLicenseState(cellsOf(info)[3] ?? "") ||
    normalizeLicenseState(cellsOf(dmv)[8] ?? "") ||
    normalizeLicenseState(cellsOf(inactive)[4] ?? "");
}
