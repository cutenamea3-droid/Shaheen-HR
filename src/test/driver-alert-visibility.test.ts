import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import {
  analyzeRow,
  isExpiredIssue,
  isMissingIssue,
  rowIssueBorderKind,
  rowIssueDotClass,
  rowIssueSurfaceClass,
  type Issue,
} from "@/lib/alerts";
import { buildSeed, headersOf, SECTIONS, type Row } from "@/lib/sections";
import { collectTempNotes, countTempNotes } from "@/lib/driver-meta";

function row(partial: Partial<Row> & { cells: string[] }): Row {
  const r: Row = {
    id: partial.id ?? "r1",
    driverId: partial.driverId ?? "d1",
    cells: partial.cells,
  };
  if (partial.addedAt != null) r.addedAt = partial.addedAt;
  return r;
}

function iso(offset: number) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

test("rowIssueBorderKind distinguishes expired / missing / warn / applied / note", () => {
  expect(
    rowIssueBorderKind([{ tone: "danger", label: "DMV expired 2d ago", col: 3 }]),
  ).toBe("expired");
  expect(rowIssueBorderKind([{ tone: "danger", label: "CDL missing", col: 2 }])).toBe("missing");
  expect(
    rowIssueBorderKind([{ tone: "warn", label: "Medical expires in 3d", col: 2 }]),
  ).toBe("warn");
  expect(
    rowIssueBorderKind([{ tone: "info", label: "Annual Query: Applied + 5 Days Remaining", col: 1 }]),
  ).toBe("applied");
  expect(rowIssueBorderKind([{ tone: "note", label: "Notes: note", col: 5 }])).toBe("note");
  expect(rowIssueBorderKind([])).toBe("none");
});

test("all attention rows use familiar red wash and red indicator dot", () => {
  for (const kind of ["expired", "missing", "warn", "applied", "note"] as const) {
    expect(rowIssueSurfaceClass(kind)).toBe("bg-danger-row");
    expect(rowIssueDotClass(kind)).toBe("bg-danger");
  }
  expect(rowIssueSurfaceClass("none")).toBe("bg-card");
  expect(rowIssueDotClass("none")).toBe("bg-muted-foreground");
});

test("filled normal note is analyzeRow note tone; empty note is not an issue", () => {
  const def = SECTIONS.find((s) => s.id === "medical")!;
  const headers = def.types.map((_, i) => `h${i}`);
  const noteCol = def.types.indexOf("note");
  expect(noteCol).toBeGreaterThanOrEqual(0);

  const empty = row({
    cells: ["Driver", "Valid", iso(90), "", "", "Active", "", ""],
  });
  empty.cells[noteCol] = "";
  const emptyOut = analyzeRow(def, headers, empty);
  expect(emptyOut.issues.some((i) => i.tone === "note")).toBe(false);
  expect(emptyOut.cellTone[noteCol]).toBeUndefined();

  const filled = row({
    cells: ["Driver", "Valid", iso(90), "", "", "Active", "", ""],
  });
  filled.cells[noteCol] = "Call clinic Monday";
  const filledOut = analyzeRow(def, headers, filled);
  expect(filledOut.issues.some((i) => i.tone === "note" && i.col === noteCol)).toBe(true);
  expect(filledOut.cellTone[noteCol]).toBe("note");
  expect(isExpiredIssue(filledOut.issues.find((i) => i.tone === "note")!)).toBe(false);
  expect(isMissingIssue(filledOut.issues.find((i) => i.tone === "note")!)).toBe(false);
  expect(rowIssueBorderKind(filledOut.issues)).toBe("note");
});

test("tempnote never enters analyzeRow and stays separate from notes attention", () => {
  const data = buildSeed();
  const def = SECTIONS.find((s) => s.id === "dmv")!;
  const tempCol = def.types.indexOf("tempnote");
  const noteCol = def.types.indexOf("note");
  expect(tempCol).toBeGreaterThanOrEqual(0);
  const r = data.sections.dmv.rows[0]!;
  const before = countTempNotes(data, r.driverId);

  const patched: Row = {
    ...r,
    cells: [...r.cells],
  };
  while (patched.cells.length <= Math.max(tempCol, noteCol)) patched.cells.push("");
  patched.cells[tempCol] = "Bring DEL paperwork";
  if (noteCol >= 0) patched.cells[noteCol] = "";

  const { issues, cellTone } = analyzeRow(def, headersOf(data.sections.dmv), patched);
  expect(issues.every((i) => i.col !== tempCol)).toBe(true);
  expect(cellTone[tempCol]).toBeUndefined();
  expect(issues.some((i) => i.tone === "note" && /temporary/i.test(i.label))).toBe(false);

  const withTemp = {
    ...data,
    sections: {
      ...data.sections,
      dmv: {
        ...data.sections.dmv,
        rows: data.sections.dmv.rows.map((row) =>
          row.id === r.id
            ? {
                ...row,
                cells: row.cells.map((c, i) => (i === tempCol ? "Bring DEL paperwork" : c)),
              }
            : row,
        ),
      },
    },
  };
  expect(countTempNotes(withTemp, r.driverId)).toBeGreaterThan(before);
  expect(collectTempNotes(withTemp, r.driverId).some((n) => /DEL/i.test(n.text))).toBe(true);
});

test("note create then clear updates note issue inclusion immediately", () => {
  const def = SECTIONS.find((s) => s.id === "dmv")!;
  const headers = def.types.map((_, i) => `h${i}`);
  const noteCol = def.types.indexOf("note");
  const cells = [
    "Alpha",
    "CA",
    "Valid",
    iso(40),
    "NONE",
    "",
    "Active",
    "",
    "CA",
    "",
  ];
  while (cells.length <= noteCol) cells.push("");
  cells[noteCol] = "Follow up on fax";
  let current = row({ cells: [...cells] });
  let out = analyzeRow(def, headers, current);
  expect(out.issues.some((i) => i.tone === "note")).toBe(true);
  expect(rowIssueBorderKind(out.issues)).toBe("note");

  cells[noteCol] = "";
  current = row({ cells: [...cells] });
  out = analyzeRow(def, headers, current);
  expect(out.issues.some((i) => i.tone === "note")).toBe(false);
  expect(rowIssueBorderKind(out.issues)).toBe("none");
});

test("expired + note still ranks as expired (danger surface, not note wash)", () => {
  const issues: Issue[] = [
    { tone: "note", label: "Notes: note", col: 5 },
    { tone: "danger", label: "Medical expired 1d ago", col: 2 },
  ];
  expect(rowIssueBorderKind(issues)).toBe("expired");
  expect(rowIssueSurfaceClass(rowIssueBorderKind(issues))).toBe("bg-danger-row");
});

test("styles lock stronger alert reds and amber note tokens", () => {
  const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
  expect(css).toMatch(/--danger:\s*#C62828/i);
  expect(css).toMatch(/--danger-border:\s*#DC2626/i);
  expect(css).toMatch(/--danger-soft:\s*#FDE8E8/i);
  expect(css).toMatch(/--danger-row:\s*#FAD5D9/i);
  expect(css).toMatch(/--danger-text:\s*#991B1B/i);
  expect(css).toMatch(/--warn:\s*#B45309/i);
  expect(css).toMatch(/--warn-soft:\s*#FFF1D6/i);
  expect(css).toMatch(/--note:\s*#B45309/i);
  expect(css).toMatch(/--note-soft:\s*#FFF1D6/i);
  // Never self-reference --danger (empties solid bg-danger in browsers)
  expect(css).not.toMatch(/--danger:\s*var\(--danger/);
  expect(css).toMatch(/html:not\(\.dark\)\s+\.bg-danger\s*\{[\s\S]*?background-color:\s*#C62828/i);
  // Dark mode must not strip danger chip borders to transparent
  expect(css).not.toMatch(/\.dark td \.border-danger \{ border-color: transparent; \}/);
  expect(css).toMatch(/tracker-tempnote-badge/);
  expect(css).toContain("tr.row-selected:has(> td.bg-danger-row)");
  // Alert rows remain pink when idle, but turn blue with a subtle pink tint on click.
  expect(css).toContain("background-color: color-mix(in srgb, var(--sel-fill) 80%, var(--danger-row) 20%) !important;");
  expect(css).not.toContain("--sel-fill: var(--danger-row)");
  expect(css).toMatch(/tr\.row-selected:has\(> td\.bg-danger-row\) > td:first-child\s*\{\s*background-color:\s*var\(--sel-line\) !important;/);
  // Preserve the regular selected-row blue accent, and leave unselected danger tokens intact.
  expect(css).toMatch(/tr\.row-selected\s*\{\s*--sel-fill:\s*color-mix\(in srgb, var\(--brand-blue/);
});

test("sidebar alert badges always stay red with white text, even when active", () => {
  const shell = readFileSync(resolve(process.cwd(), "src/components/tracker/AppShell.tsx"), "utf8");
  expect(shell).toContain("rounded-full bg-danger px-2");
  expect(shell).not.toContain('active ? "bg-white/95 text-primary');
});

test("cells TONE_BOX note uses amber note tokens; danger border is solid", () => {
  const src = readFileSync(resolve(process.cwd(), "src/components/tracker/cells.tsx"), "utf8");
  expect(src).toMatch(/note:\s*"bg-note-soft border-warn\/45 text-note"/);
  expect(src).toMatch(/danger:\s*"bg-danger-soft border-danger text-danger"/);
});

test("DataTable / DriverCards use shared red row-surface helper", () => {
  const table = readFileSync(
    resolve(process.cwd(), "src/components/tracker/DataTable.tsx"),
    "utf8",
  );
  const cards = readFileSync(
    resolve(process.cwd(), "src/components/tracker/DriverCards.tsx"),
    "utf8",
  );
  expect(table).toMatch(/rowIssueSurfaceClass/);
  expect(table).toMatch(/rowIssueDotClass/);
  expect(table).not.toMatch(/issues\.length > 0 \? "bg-danger-row"/);
  expect(cards).toMatch(/rowIssueSurfaceClass/);
  expect(cards).not.toMatch(/d\.issues > 0 \? "bg-danger-row"/);
});
