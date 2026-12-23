import { SECTIONS, cellsOf, rowsOf, type AppData } from "./sections";

type SearchEntry = { names: string[]; identifiers: string[] };

function normalize(value: string) {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\p{M}\p{Cf}]/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function compact(value: string) {
  return value.replace(/ /g, "");
}

/** Index identity fields only, with aliases taken from rows linked by driver ID. */
export function buildDriverSearchIndex(data: AppData) {
  const index = new Map<string, SearchEntry>();
  for (const { id } of SECTIONS) {
    for (const row of rowsOf(data.sections[id])) {
      if (!row?.driverId) continue;
      let entry = index.get(row.driverId);
      if (!entry) {
        entry = { names: [], identifiers: [normalize(row.driverId)] };
        index.set(row.driverId, entry);
      }
      const cells = cellsOf(row);
      const name = normalize(cells[0] ?? "");
      if (name && !entry.names.includes(name)) entry.names.push(name);
      const fields =
        id === "info"
          ? cells.slice(1, 4)
          : id === "dmv"
            ? [cells[1], cells[8]]
            : id === "ssccdl"
              ? [cells[1]]
              : [];
      for (const field of fields) {
        const value = normalize(field ?? "");
        if (value && !entry.identifiers.includes(value)) entry.identifiers.push(value);
      }
    }
  }
  return index;
}

/** A single missing, extra, changed, or adjacent swapped letter. */
function isOneTypo(term: string, word: string) {
  if (Math.abs(term.length - word.length) > 1) return false;
  const [shorter, longer] = term.length <= word.length ? [term, word] : [word, term];
  let i = 0;
  while (i < shorter.length && shorter[i] === longer[i]) i++;
  if (shorter.length !== longer.length) return shorter.slice(i) === longer.slice(i + 1);
  return (
    shorter.slice(i + 1) === longer.slice(i + 1) ||
    (shorter[i] === longer[i + 1] &&
      shorter[i + 1] === longer[i] &&
      shorter.slice(i + 2) === longer.slice(i + 2))
  );
}

/** Positive scores match. Exact matches outrank token and typo matches in Quick Find. */
export function driverSearch(query: string) {
  const needle = normalize(query);
  const terms = [...new Set(needle.split(" "))];
  const joined = compact(needle);
  return (entry?: SearchEntry, sectionValues: readonly string[] = []) => {
    if (!needle) return 1;
    const names = entry?.names ?? [];
    const identifiers = entry?.identifiers ?? [];
    const fields = [...names, ...identifiers, ...sectionValues.map(normalize)];
    if (fields.includes(needle)) return 1;
    if (fields.some((field) => field.includes(needle))) return 0.9;
    if (
      joined.length >= 3 &&
      [...names, ...identifiers].some((field) => compact(field).includes(joined))
    )
      return 0.85;
    const unmatched = terms.filter(
      (term) =>
        !fields.some(
          (field) => field.includes(term) || (/\p{N}/u.test(term) && compact(field).includes(term)),
        ),
    );
    if (!unmatched.length) return 0.75;
    const [typo] = unmatched;
    if (
      unmatched.length === 1 &&
      typo.length >= 5 &&
      /^\p{L}+$/u.test(typo) &&
      names.some((name) => name.split(" ").some((word) => isOneTypo(typo, word)))
    ) {
      return 0.45;
    }
    return 0;
  };
}
