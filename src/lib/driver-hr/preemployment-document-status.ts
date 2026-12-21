import { cellsOf, rowsOf, type AppData, type Row } from "../sections";

export type PreEmploymentDocumentPresence = {
  chainOfCustody: boolean;
  drugTest: boolean;
};

export type PreEmploymentChecklist = ReadonlyMap<string, PreEmploymentDocumentPresence>;
const DRUG_TEST_COLUMN = 8;
const CHAIN_OF_CUSTODY_COLUMN = 9;
const linkedColumns = new WeakMap<Row, ReadonlySet<number>>();

export function isLinkedPreEmploymentStatus(row: Row, column: number): boolean {
  return linkedColumns.get(row)?.has(column) ?? false;
}

/** Overlay paperwork presence on the current view. Saved statuses stay editable and recoverable. */
export function withPreEmploymentDocuments(data: AppData, presence: PreEmploymentChecklist): AppData {
  const docs = data.sections.docs;
  if (!docs || !presence.size) return data;
  let changed = false;
  const rows = rowsOf(docs).map((row) => {
    if (!row?.driverId) return row;
    const evidence = presence.get(row.driverId);
    if (!evidence) return row;
    const cells = cellsOf(row);
    const applies = (column: number) => {
      const status = (cells[column] ?? "").trim().toLowerCase();
      return !status || status === "missing";
    };
    const columns = new Set<number>();
    if (evidence.drugTest && applies(DRUG_TEST_COLUMN)) columns.add(DRUG_TEST_COLUMN);
    if (evidence.chainOfCustody && applies(CHAIN_OF_CUSTODY_COLUMN)) columns.add(CHAIN_OF_CUSTODY_COLUMN);
    if (!columns.size) return row;
    for (const column of columns) cells[column] = "Valid";
    const next = { ...row, cells };
    linkedColumns.set(next, columns);
    changed = true;
    return next;
  });
  return changed ? { ...data, sections: { ...data.sections, docs: { ...docs, rows } } } : data;
}
