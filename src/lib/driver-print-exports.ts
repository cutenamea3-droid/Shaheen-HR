/**
 * Driver-only print / CSV helpers for morning triage exports.
 * Never touches Admin stores or auth.
 */
import logo from "@/assets/logo.jpg.asset.json";
import { analyzeRow, fmtDate, rowIsActive, today } from "./alerts";
import {
  annualQueryTypeOf,
  matchesClearinghouseQueryFilter,
  queriesRowDriverName,
  typeLabel,
} from "./clearinghouse-queries";
import {
  enrollmentPhaseLabelOf,
  isDelCompleted,
  isEnrolled,
} from "./dmv-enrollment";
import { isNewDriver, isOwnerOperator } from "./driver-meta";
import { downloadReportPdf } from "./pdf";
import { SECTIONS, cellsOf, headersOf, rowsOf, type AppData } from "./sections";

type Data = AppData;

function asText(v: unknown) {
  return v == null ? "" : typeof v === "string" ? v : String(v);
}

function csvEscape(v: unknown) {
  const s = asText(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function esc(s: unknown) {
  return asText(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Build Today Expired “red list” rows (company active, expired-date issues). */
export function buildExpiredRedListRows(data: Data): string[][] {
  const out: string[][] = [];
  for (const def of SECTIONS) {
    if (def.id === "inactive") continue;
    const sec = data.sections[def.id];
    if (!sec || !Array.isArray(sec.rows)) continue;
    const headers = headersOf(sec);
    for (const row of sec.rows) {
      if (isNewDriver(data, row.driverId) || isOwnerOperator(data, row.driverId)) {
        continue;
      }
      if (!rowIsActive(def, row, data)) continue;
      const { issues } = analyzeRow(def, headers, row);
      const expired = issues.filter(
        (i) => i.tone === "danger" && /expired/i.test(i.label),
      );
      if (!expired.length) continue;
      const name = asText(cellsOf(row)[0]) || queriesRowDriverName(row);
      out.push([
        name,
        asText(def.short ?? def.title),
        expired.map((i) => i.label).join("; "),
      ]);
    }
  }
  out.sort((a, b) => a[0]!.localeCompare(b[0]!, undefined, { sensitivity: "base" }));
  return out;
}

/** Printable PDF one-pager of Today Expired red list (#20). */
export function downloadExpiredRedListPdf(data: Data) {
  const rows = buildExpiredRedListRows(data);
  downloadReportPdf(
    "Today Expired Red List",
    `${rows.length} expired item${rows.length === 1 ? "" : "s"}`,
    ["Driver", "Section", "Expired issues"],
    rows,
  );
  return rows.length;
}

export type NeedsReviewAnnualRow = {
  driver: string;
  annualType: string;
  annualExpiry: string;
  annualStatus: string;
  reason: string;
};

/** Needs Review Annual-type rows for morning FMCSA CSV (#40). */
export function buildNeedsReviewAnnualRows(data: Data): NeedsReviewAnnualRow[] {
  const sec = data.sections.queries;
  if (!sec || !Array.isArray(sec.rows)) return [];
  const out: NeedsReviewAnnualRow[] = [];
  for (const row of sec.rows) {
    if (!matchesClearinghouseQueryFilter(row, "needs_review")) continue;
    const cells = cellsOf(row);
    const type = annualQueryTypeOf(row);
    out.push({
      driver: queriesRowDriverName(row) || asText(cells[0]) || "(unnamed)",
      annualType: type ? typeLabel(type) : "Unset (Needs Review)",
      annualExpiry: asText(cells[2]),
      annualStatus: asText(cells[1]),
      reason: type == null ? "Annual type unset" : "Flagged Needs Review",
    });
  }
  out.sort((a, b) => a.driver.localeCompare(b.driver, undefined, { sensitivity: "base" }));
  return out;
}

export function downloadNeedsReviewAnnualCsv(data: Data) {
  const rows = buildNeedsReviewAnnualRows(data);
  const head = ["Driver", "Annual Type", "Annual Expiry", "Annual Status", "Reason"];
  const lines = [
    head.join(","),
    ...rows.map((r) =>
      [r.driver, r.annualType, r.annualExpiry, r.annualStatus, r.reason].map(csvEscape).join(","),
    ),
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `shaheen-needs-review-annual-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return rows.length;
}

export type EnrollmentRosterRow = {
  driver: string;
  del: string;
  enrolled: string;
  phase: string;
  delDate: string;
  enrolledDate: string;
};

/** DMV enrollment roster for audit day (#50). */
export function buildDmvEnrollmentRoster(data: Data): EnrollmentRosterRow[] {
  const sec = data.sections.dmv;
  if (!sec || !Array.isArray(sec.rows)) return [];
  const out: EnrollmentRosterRow[] = [];
  for (const row of rowsOf(sec)) {
    if (isNewDriver(data, row.driverId) || isOwnerOperator(data, row.driverId)) {
      continue;
    }
    out.push({
      driver: asText(cellsOf(row)[0]) || "(unnamed)",
      del: isDelCompleted(row) ? "Yes" : "No",
      enrolled: isEnrolled(row) ? "Yes" : "No",
      phase: enrollmentPhaseLabelOf(row),
      delDate: asText(row.delCompletedDate),
      enrolledDate: asText(row.enrolledDate),
    });
  }
  out.sort((a, b) => a.driver.localeCompare(b.driver, undefined, { sensitivity: "base" }));
  return out;
}

/** Print window for DMV DEL / Enrolled roster (#50). */
export function printDmvEnrollmentRoster(data: Data): boolean {
  const rows = buildDmvEnrollmentRoster(data);
  const dateStr = fmtDate(today());
  const body = rows.length
    ? rows
        .map(
          (r) => `<tr>
        <td>${esc(r.driver)}</td>
        <td>${esc(r.del)}</td>
        <td>${esc(r.delDate || "—")}</td>
        <td>${esc(r.enrolled)}</td>
        <td>${esc(r.enrolledDate || "—")}</td>
        <td>${esc(r.phase)}</td>
      </tr>`,
        )
        .join("")
    : `<tr><td colspan="6" style="text-align:center;padding:24px">No company drivers.</td></tr>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>DMV Enrollment Roster — Shaheen Transport LLC</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: Georgia, "Times New Roman", serif; margin: 0; color: #1a1208; background: #fff; }
  .wrap { padding: 24px 32px; }
  .hdr { display: flex; align-items: center; gap: 16px; border-bottom: 3px solid #d9711f; padding-bottom: 16px; margin-bottom: 20px; }
  .hdr img { width: 64px; height: 64px; object-fit: contain; border-radius: 10px; }
  .hdr h1 { margin: 0; font-size: 22px; }
  .hdr p { margin: 4px 0 0; font-size: 13px; color: #5a4a38; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #c9b8a4; padding: 8px 10px; text-align: left; }
  th { background: #342818; color: #fff; font-size: 11px; text-transform: uppercase; }
  tr:nth-child(even) td { background: #fdf6ec; }
  .actions { margin-bottom: 16px; display: flex; gap: 8px; }
  .actions button { font: inherit; font-weight: 700; padding: 8px 14px; border-radius: 8px; border: 2px solid #342818; background: #d9711f; color: #fff; cursor: pointer; }
  .actions button.secondary { background: #fff; color: #342818; }
  @media print {
    .actions { display: none !important; }
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .wrap { padding: 0; }
  }
</style>
</head>
<body>
  <div class="wrap">
    <div class="actions">
      <button type="button" onclick="window.print()">Print</button>
      <button type="button" class="secondary" onclick="window.close()">Close</button>
    </div>
    <header class="hdr">
      <img src="${esc(logo.url)}" alt="Shaheen Transport LLC logo"/>
      <div>
        <h1>Shaheen Transport LLC — DMV Enrollment Roster</h1>
        <p>Generated ${esc(dateStr)} · ${rows.length} driver${rows.length === 1 ? "" : "s"} · DEL + Enrolled audit</p>
      </div>
    </header>
    <table>
      <thead><tr>
        <th>Driver</th><th>DEL</th><th>DEL Date</th><th>Enrolled</th><th>Enrolled Date</th><th>Phase</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
  </div>
  <script>window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 250); });</script>
</body>
</html>`;

  const w = window.open("", "_blank", "noopener,noreferrer,width=1100,height=800");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}
