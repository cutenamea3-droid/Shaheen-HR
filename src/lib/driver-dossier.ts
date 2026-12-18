/**
 * Full Driver Dossier — print HTML + premium PDF.
 * Includes valid items and issues (not issues-only). Scoped by stable driverId.
 */
import logo from "@/assets/logo.jpg.asset.json";
import {
  appliedExpiryView,
  complianceScore,
  fmtCell,
  fmtDate,
  normStatus,
  statusExpiryCol,
  today,
} from "./alerts";
import {
  asPdfText,
  complianceAutoTable,
  createCompliancePdfDoc,
  drawComplianceHeader,
  drawComplianceSectionHead,
  drawSummaryCards,
  drawWrappedParagraph,
  ensureSpace,
  finalizeCompliancePdf,
  isoDateStamp,
  sanitizePdfFilenamePart,
  type ComplianceWordStatus,
} from "./compliance-pdf";
import {
  dossierWordStatus,
  isActionableWordStatus,
  wordStatusUrgency,
} from "./dossier-status";
import { dateOfHireOf, formatHireDateDisplay } from "./driver-hr/hire-date";
import { displayDriverLicenseState } from "./driver-license-state-sync";
import { cellsOf, driverEmploymentStatus, headersOf, normName, type AppData } from "./sections";

export interface DossierLine {
  label: string;
  status: string;
  /** Word badge for print/PDF (EXPIRED, VALID, …). */
  wordStatus: ComplianceWordStatus;
  expiry: string;
  notes: string;
  /** Optional group heading for print layout (e.g. Clearinghouse, Other Docs). */
  section?: string;
}

export interface DossierRecordLine {
  source: string;
  document: string;
  status: string;
  wordStatus: ComplianceWordStatus;
  expiry: string;
  notes: string;
}

export interface DossierOverviewCounts {
  expired: number;
  missing: number;
  invalid: number;
  expiringSoon: number;
  applied: number;
  appliedExpired: number;
  pending: number;
  valid: number;
  unable: number;
  n_a: number;
  critical: number;
  totalTracked: number;
}

export interface DriverDossier {
  driverId: string;
  name: string;
  cdl: string;
  employment: string;
  /** Optional Date of Hire display (MM/DD/YYYY); empty when unset — never invent. */
  dateOfHire: string;
  phone: string;
  email: string;
  state: string;
  overview: DossierOverviewCounts;
  /** Critical / actionable items first (subset of lines + otherDocs). */
  criticalIssues: DossierLine[];
  lines: DossierLine[];
  otherDocs: DossierLine[];
  records: DossierRecordLine[];
}

function cell(row: { cells?: unknown } | undefined, i: number) {
  return (cellsOf(row)[i] ?? "").trim();
}

function statusOf(row: { cells: string[] } | undefined, i: number) {
  const raw = cell(row, i);
  return normStatus(raw) || raw || "—";
}

/** Status cell with Applied × Expiration enrichment when a paired expiry exists. */
function statusDisplay(sectionId: string, statusCol: number, row: { cells: string[] } | undefined): string {
  const raw = cell(row, statusCol);
  const normalized = normStatus(raw);
  if (!normalized && !raw) return "—";
  if (normalized !== "Applied") return normalized || raw;
  const expCol = statusExpiryCol(sectionId, statusCol);
  if (expCol == null) return "Applied";
  return appliedExpiryView(cell(row, expCol))?.label ?? "Applied";
}

function onlyThisDriver<T extends { driverId: string }>(rows: T[] | undefined, driverId: string): T | undefined {
  if (!Array.isArray(rows)) return undefined;
  return rows.find((r) => r.driverId === driverId);
}

const DEFAULT_DOC_HEADERS = [
  "Annual Query Consent Form",
  "Drug & Alcohol Consent Form",
  "Employment Application",
  "Company Policy",
  "Drug & Alcohol Policy",
  "Statement of On-Duty Hours",
  "Pre-Employment Drug Test",
  "Chain of Custody",
  "DMV Printout",
  "Road Test",
  "I-9",
  "W-4",
];

const RECORD_TABS = [
  { id: "rec_drivers", label: "Driver Extra Documents" },
  { id: "rec_owners", label: "Owner Operators" },
  { id: "rec_mechanics", label: "Mechanics" },
] as const;

function emptyOverview(): DossierOverviewCounts {
  return {
    expired: 0,
    missing: 0,
    invalid: 0,
    expiringSoon: 0,
    applied: 0,
    appliedExpired: 0,
    pending: 0,
    valid: 0,
    unable: 0,
    n_a: 0,
    critical: 0,
    totalTracked: 0,
  };
}

function tallyWord(overview: DossierOverviewCounts, word: ComplianceWordStatus) {
  overview.totalTracked++;
  switch (word) {
    case "EXPIRED":
      overview.expired++;
      overview.critical++;
      break;
    case "MISSING":
      overview.missing++;
      overview.critical++;
      break;
    case "INVALID":
      overview.invalid++;
      overview.critical++;
      break;
    case "EXPIRING SOON":
      overview.expiringSoon++;
      overview.critical++;
      break;
    case "APPLIED":
      overview.applied++;
      break;
    case "APPLIED+EXPIRED":
      overview.appliedExpired++;
      overview.critical++;
      break;
    case "PENDING":
      overview.pending++;
      break;
    case "VALID":
      overview.valid++;
      break;
    case "UNABLE TO VERIFY":
      overview.unable++;
      overview.critical++;
      break;
    case "N/A":
      overview.n_a++;
      break;
  }
}

function buildOtherDocs(data: AppData, driverId: string): DossierLine[] {
  const docs = onlyThisDriver(data.sections.docs?.rows, driverId);
  if (!docs) return [];
  const headers = headersOf(data.sections.docs);
  const lines: DossierLine[] = [];
  for (let i = 2; i <= 13; i++) {
    const label = (headers[i] ?? DEFAULT_DOC_HEADERS[i - 2] ?? `Document ${i - 1}`).trim() || `Document ${i - 1}`;
    const status = statusOf(docs, i);
    // Skip-blank: empty / dash status omitted from Other Docs detail.
    if (status === "—" || !status) continue;
    const wordStatus = dossierWordStatus({
      statusRaw: cell(docs, i),
      noExpiryRequired: true,
    });
    lines.push({
      section: "Other Docs",
      label,
      status,
      wordStatus,
      expiry: "—",
      notes: "—",
    });
  }
  return lines;
}

/** Extra Records rows whose Name matches this driver only (never another driver). */
function buildRelevantRecords(data: AppData, driverName: string): DossierRecordLine[] {
  const key = normName(driverName);
  if (!key) return [];
  const out: DossierRecordLine[] = [];
  for (const tab of RECORD_TABS) {
    const rows = data.sections[tab.id]?.rows;
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (normName(cell(row, 0)) !== key) continue;
      const status = statusOf(row, 2);
      const expiryRaw = cell(row, 3);
      out.push({
        source: tab.label,
        document: cell(row, 1) || "—",
        status,
        wordStatus: dossierWordStatus({ statusRaw: cell(row, 2), expiryRaw }),
        expiry: fmtCell(expiryRaw) || "—",
        notes: cell(row, 4) || "—",
      });
    }
  }
  return out;
}

function mkLine(
  section: string,
  label: string,
  status: string,
  wordStatus: ComplianceWordStatus,
  expiry: string,
  notes: string,
): DossierLine {
  return { section, label, status, wordStatus, expiry, notes };
}

/** Compliance snapshot for one driver (print + PDF dossier). Scoped strictly by driverId. */
export function buildDriverDossier(data: AppData, driverId: string): DriverDossier {
  const dmv = onlyThisDriver(data.sections.dmv?.rows, driverId);
  const medical = onlyThisDriver(data.sections.medical?.rows, driverId);
  const queries = onlyThisDriver(data.sections.queries?.rows, driverId);
  const ssccdl = onlyThisDriver(data.sections.ssccdl?.rows, driverId);
  const docs = onlyThisDriver(data.sections.docs?.rows, driverId);
  const info = onlyThisDriver(data.sections.info?.rows, driverId);
  const hireRaw = dateOfHireOf(data, driverId);
  const hireDisplay = hireRaw ? formatHireDateDisplay(hireRaw) || hireRaw : "";

  const name =
    cell(dmv, 0) ||
    cell(ssccdl, 0) ||
    cell(medical, 0) ||
    cell(queries, 0) ||
    cell(docs, 0) ||
    cell(info, 0) ||
    "—";
  const cdl = cell(ssccdl, 1) || cell(dmv, 1) || "—";

  let docsStatus = "—";
  let docsNotes = "";
  let docsWord: ComplianceWordStatus = "N/A";
  if (docs) {
    let valid = 0;
    for (let i = 2; i <= 13; i++) if (normStatus(cell(docs, i)) === "Valid") valid++;
    docsStatus = `${complianceScore(docs)}% · ${valid}/12 valid`;
    docsNotes = cell(docs, 14);
    docsWord = valid === 12 ? "VALID" : valid === 0 ? "MISSING" : "PENDING";
  }

  const dmvExpiry = cell(dmv, 3);
  const medExpiry = cell(medical, 2);
  const annualExpiry = cell(queries, 2);
  const preExpiry = cell(queries, 4);
  const cdlExpiry = cell(ssccdl, 3);

  const lines: DossierLine[] = [
    mkLine(
      "DMV",
      "DMV Pull Notice",
      statusDisplay("dmv", 2, dmv),
      dossierWordStatus({ statusRaw: cell(dmv, 2), expiryRaw: dmvExpiry }),
      fmtCell(dmvExpiry) || "—",
      [cell(dmv, 4) ? `Report: ${cell(dmv, 4)}` : "", cell(dmv, 5)].filter(Boolean).join(" · ") || "—",
    ),
    mkLine(
      "Medical",
      "Medical Certificate",
      statusOf(medical, 1),
      dossierWordStatus({ statusRaw: cell(medical, 1), expiryRaw: medExpiry }),
      fmtCell(medExpiry) || "—",
      cell(medical, 3) || "—",
    ),
    mkLine(
      "Clearinghouse",
      "Pre-Employment Query",
      statusDisplay("queries", 3, queries),
      dossierWordStatus({ statusRaw: cell(queries, 3), expiryRaw: preExpiry }),
      fmtCell(preExpiry) || "—",
      cell(queries, 5) || "—",
    ),
    mkLine(
      "Clearinghouse",
      "Annual Query",
      statusDisplay("queries", 1, queries),
      dossierWordStatus({ statusRaw: cell(queries, 1), expiryRaw: annualExpiry }),
      fmtCell(annualExpiry) || "—",
      cell(queries, 5) || "—",
    ),
    mkLine(
      "SSC / CDL",
      "CDL",
      statusOf(ssccdl, 2),
      dossierWordStatus({ statusRaw: cell(ssccdl, 2), expiryRaw: cdlExpiry }),
      fmtCell(cdlExpiry) || "—",
      cell(ssccdl, 6) || "—",
    ),
    mkLine(
      "SSC / CDL",
      "Social Security Card",
      statusOf(ssccdl, 4),
      dossierWordStatus({ statusRaw: cell(ssccdl, 4), noExpiryRequired: true }),
      "—",
      cell(ssccdl, 6) || "—",
    ),
    mkLine(
      "Other Docs",
      "Other Documents (summary)",
      docsStatus,
      docsWord,
      "—",
      docsNotes || "—",
    ),
  ];

  const otherDocs = buildOtherDocs(data, driverId);
  const records = buildRelevantRecords(data, name);

  const overview = emptyOverview();
  for (const line of lines) {
    if (line.label === "Other Documents (summary)") continue;
    tallyWord(overview, line.wordStatus);
  }
  for (const line of otherDocs) tallyWord(overview, line.wordStatus);

  const criticalIssues = [...lines, ...otherDocs]
    .filter((l) => l.label !== "Other Documents (summary)" && isActionableWordStatus(l.wordStatus))
    .sort((a, b) => {
      const u = wordStatusUrgency(a.wordStatus) - wordStatusUrgency(b.wordStatus);
      if (u) return u;
      return a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
    });

  return {
    driverId,
    name,
    cdl,
    employment: driverEmploymentStatus(data, driverId),
    dateOfHire: hireDisplay,
    phone: cell(info, 1) || "—",
    email: cell(info, 2) || "—",
    state: displayDriverLicenseState(info, dmv, onlyThisDriver(data.sections.inactive?.rows, driverId)) || "—",
    overview,
    criticalIssues,
    lines,
    otherDocs,
    records,
  };
}

function esc(s: unknown) {
  const t = s == null ? "" : typeof s === "string" ? s : String(s);
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function logoAbsoluteUrl(): string {
  try {
    const base = typeof window !== "undefined" && window.location?.origin ? window.location.origin : "http://localhost";
    return new URL(logo.url, base).href;
  } catch {
    return logo.url;
  }
}

function badgeHtml(word: ComplianceWordStatus): string {
  const cls =
    word === "EXPIRED" || word === "MISSING" || word === "INVALID"
      ? "badge-crit"
      : word === "EXPIRING SOON" || word === "APPLIED+EXPIRED" || word === "UNABLE TO VERIFY"
        ? "badge-amber"
        : word === "APPLIED" || word === "PENDING"
          ? "badge-pending"
          : word === "VALID"
            ? "badge-ok"
            : "badge-na";
  return `<span class="badge ${cls}">${esc(word)}</span>`;
}

function tableRows(
  lines: Array<{ label: string; status: string; wordStatus?: ComplianceWordStatus; expiry: string; notes: string; section?: string }>,
  opts?: { showSection?: boolean; showBadge?: boolean },
): string {
  let lastSection = "";
  return lines
    .map((r) => {
      const section = (
        r.section == null ? "" : typeof r.section === "string" ? r.section : String(r.section)
      ).trim();
      const showBanner = !!opts?.showSection && section && section !== lastSection;
      if (showBanner) lastSection = section;
      const banner = showBanner
        ? `<tr class="section-banner"><td colspan="5"><strong>${esc(section)}</strong></td></tr>`
        : "";
      const statusCell = opts?.showBadge && r.wordStatus
        ? `${badgeHtml(r.wordStatus)}<div class="status-detail">${esc(r.status)}</div>`
        : esc(r.status);
      return `${banner}<tr>
      <td><strong>${esc(r.label)}</strong></td>
      <td>${statusCell}</td>
      <td>${esc(r.expiry)}</td>
      <td>${esc(r.notes || "—")}</td>
    </tr>`;
    })
    .join("");
}

/** Build printable HTML for one driver dossier (no side effects). */
export function renderDriverDossierHtml(data: AppData, driverId: string, opts?: { logoUrl?: string }): string {
  const dossier = buildDriverDossier(data, driverId);
  const { name, cdl, lines, otherDocs, records, employment, phone, email, state, overview, criticalIssues } =
    dossier;
  const dateStr = fmtDate(today());
  const logoSrc = esc(opts?.logoUrl ?? logoAbsoluteUrl());

  const complianceBody = tableRows(lines, { showSection: true, showBadge: true });
  const criticalBody = criticalIssues.length
    ? tableRows(criticalIssues, { showSection: true, showBadge: true })
    : `<tr><td colspan="4" class="empty">No critical compliance issues on file.</td></tr>`;
  const otherBody = otherDocs.length
    ? tableRows(otherDocs, { showBadge: true })
    : `<tr><td colspan="4" class="empty">No other documents on file for this driver.</td></tr>`;
  const recordsBody = records.length
    ? records
        .map(
          (r) => `<tr>
      <td><strong>${esc(r.source)}</strong><br/><span class="muted">${esc(r.document)}</span></td>
      <td>${badgeHtml(r.wordStatus)}<div class="status-detail">${esc(r.status)}</div></td>
      <td>${esc(r.expiry)}</td>
      <td>${esc(r.notes || "—")}</td>
    </tr>`,
        )
        .join("")
    : `<tr><td colspan="4" class="empty">No matching extra records for this driver.</td></tr>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>Driver Dossier — ${esc(name)} — Shaheen Transport LLC</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: "Segoe UI", "Helvetica Neue", Helvetica, Arial, sans-serif;
    color: #202B29;
    background: #fff;
    line-height: 1.45;
  }
  .dossier-print { padding: 20px 28px 32px; max-width: 900px; margin: 0 auto; }
  .dossier-header {
    display: flex; align-items: center; gap: 16px;
    background: #123F32; color: #fff; border-radius: 10px;
    padding: 16px 18px; margin-bottom: 16px;
    border-bottom: 4px solid #C59A45;
  }
  .dossier-header img { width: 72px; height: 72px; object-fit: contain; border-radius: 10px; background: #fff; }
  .dossier-header h1 { margin: 0; font-size: 20px; letter-spacing: 0.02em; color: #fff; }
  .dossier-header p { margin: 4px 0 0; font-size: 13px; color: #d7ebe3; }
  .dossier-meta {
    display: grid; grid-template-columns: 1fr 1fr; gap: 6px 18px;
    margin: 0 0 18px; font-size: 13px; padding: 12px 14px;
    background: #F7F9F8; border: 1px solid #B4C4BC; border-radius: 8px;
  }
  .dossier-meta strong { font-weight: 700; color: #123F32; }
  .overview {
    display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px;
    margin: 0 0 18px;
  }
  .overview .card {
    border: 1px solid #B4C4BC; border-radius: 8px; padding: 10px 12px;
    background: #F7F9F8; border-left: 4px solid #123F32;
  }
  .overview .card.crit { border-left-color: #C62828; background: #FDE8E8; }
  .overview .card.warn { border-left-color: #B45309; background: #FFF0D6; }
  .overview .card.ok { border-left-color: #087B5A; background: #DCF2EA; }
  .overview .card.info { border-left-color: #1D4ED8; background: #DBEAFE; }
  .overview .lbl { font-size: 11px; color: #5A6C66; text-transform: uppercase; letter-spacing: 0.04em; }
  .overview .val { font-size: 20px; font-weight: 800; color: #202B29; margin-top: 2px; }
  .dossier-section { margin: 0 0 18px; break-inside: avoid; page-break-inside: avoid; }
  .dossier-section h2 {
    margin: 0 0 8px; font-size: 13px; letter-spacing: 0.06em;
    text-transform: uppercase; color: #123F32; border-bottom: 2px solid #E8792A; padding-bottom: 4px;
  }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #B4C4BC; padding: 8px 10px; text-align: left; vertical-align: top; word-break: break-word; }
  th { background: #123F32; color: #fff; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; }
  tr:nth-child(even) td { background: #F0F5F3; }
  tr.section-banner td {
    background: #E8F2EE !important; color: #123F32; font-size: 11px;
    letter-spacing: 0.05em; text-transform: uppercase; border-top: 2px solid #E8792A;
  }
  td.empty { text-align: center; color: #5A6C66; font-style: italic; }
  .muted { color: #5A6C66; font-size: 11px; }
  .status-detail { margin-top: 4px; font-size: 11px; color: #5A6C66; }
  .badge {
    display: inline-block; font-size: 10px; font-weight: 800; letter-spacing: 0.03em;
    padding: 2px 7px; border-radius: 4px; border: 1px solid transparent;
  }
  .badge-crit { color: #C62828; background: #FDE8E8; border-color: #C62828; }
  .badge-amber { color: #B45309; background: #FFF0D6; border-color: #B45309; }
  .badge-pending { color: #1D4ED8; background: #DBEAFE; border-color: #1D4ED8; }
  .badge-ok { color: #087B5A; background: #DCF2EA; border-color: #087B5A; }
  .badge-na { color: #5A6C66; background: #F7F9F8; border-color: #B4C4BC; }
  .dossier-footer {
    margin-top: 20px; padding-top: 10px; border-top: 2px solid #C59A45;
    font-size: 11px; color: #5A6C66;
  }
  .dossier-actions { margin-bottom: 16px; display: flex; gap: 8px; }
  .dossier-actions button {
    font: inherit; font-weight: 700; padding: 8px 14px; border-radius: 8px;
    border: 2px solid #123F32; background: #E8792A; color: #fff; cursor: pointer;
  }
  .dossier-actions button.secondary { background: #fff; color: #123F32; }
  @page { size: letter; margin: 12mm; }
  @media print {
    .dossier-actions, .tracker-no-print, .no-print { display: none !important; }
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; background: #fff; }
    .dossier-print { padding: 0; max-width: none; }
    .dossier-section, tr, .dossier-header, .dossier-meta, .overview .card {
      break-inside: avoid; page-break-inside: avoid;
    }
    thead { display: table-header-group; }
    h2 { break-after: avoid; page-break-after: avoid; }
  }
</style>
</head>
<body>
  <div class="dossier-print" data-driver-id="${esc(driverId)}">
    <div class="dossier-actions tracker-no-print no-print">
      <button type="button" onclick="window.print()">Print / Save as PDF</button>
      <button type="button" class="secondary" onclick="window.close()">Close</button>
    </div>
    <header class="dossier-header">
      <img src="${logoSrc}" alt="Shaheen Transport LLC logo"/>
      <div>
        <h1>SHAHEEN TRANSPORT LLC — DRIVER DOSSIER</h1>
        <p>Full compliance file · Printed ${esc(dateStr)}</p>
      </div>
    </header>
    <div class="dossier-meta">
      <div><strong>Driver:</strong> ${esc(name)}</div>
      <div><strong>CDL / License:</strong> ${esc(cdl)}</div>
      <div><strong>Employment:</strong> ${esc(employment)}</div>
      <div><strong>Date of Hire:</strong> ${esc(dossier.dateOfHire || "—")}</div>
      <div><strong>State:</strong> ${esc(state)}</div>
      <div><strong>Phone:</strong> ${esc(phone)}</div>
      <div><strong>Email:</strong> ${esc(email)}</div>
      <div><strong>Printed:</strong> ${esc(dateStr)}</div>
      <div><strong>Driver ID:</strong> ${esc(driverId)}</div>
    </div>
    <div class="overview" aria-label="Executive overview">
      <div class="card crit"><div class="lbl">Critical</div><div class="val">${overview.critical}</div></div>
      <div class="card crit"><div class="lbl">Expired</div><div class="val">${overview.expired + overview.appliedExpired}</div></div>
      <div class="card warn"><div class="lbl">Expiring soon</div><div class="val">${overview.expiringSoon}</div></div>
      <div class="card info"><div class="lbl">Applied</div><div class="val">${overview.applied}</div></div>
      <div class="card crit"><div class="lbl">Missing / Invalid</div><div class="val">${overview.missing + overview.invalid}</div></div>
      <div class="card ok"><div class="lbl">Valid</div><div class="val">${overview.valid}</div></div>
      <div class="card"><div class="lbl">Unable to verify</div><div class="val">${overview.unable}</div></div>
      <div class="card"><div class="lbl">Tracked items</div><div class="val">${overview.totalTracked}</div></div>
    </div>
    <section class="dossier-section">
      <h2>Critical issues first</h2>
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th>Status</th>
            <th>Expiration</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>${criticalBody}</tbody>
      </table>
    </section>
    <section class="dossier-section">
      <h2>Full compliance overview</h2>
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th>Status</th>
            <th>Expiration</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>${complianceBody}</tbody>
      </table>
    </section>
    <section class="dossier-section">
      <h2>Other documents</h2>
      <table>
        <thead>
          <tr>
            <th>Document</th>
            <th>Status</th>
            <th>Expiration</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>${otherBody}</tbody>
      </table>
    </section>
    <section class="dossier-section">
      <h2>Relevant records</h2>
      <table>
        <thead>
          <tr>
            <th>Source / Document</th>
            <th>Status</th>
            <th>Expiration</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>${recordsBody}</tbody>
      </table>
    </section>
    <p class="dossier-footer">Shaheen Transport LLC · Confidential driver compliance dossier · ${esc(name)} only · Driver ID ${esc(driverId)} · CONFIDENTIAL</p>
  </div>
  <script>
    (function () {
      function go() {
        try { window.focus(); } catch (e) {}
        window.print();
      }
      function schedule() { setTimeout(go, 200); }
      if (document.readyState === "complete") schedule();
      else window.addEventListener("load", schedule);
    })();
  </script>
</body>
</html>`;
}

function printViaIframe(html: string): boolean {
  if (typeof document === "undefined") return false;
  const iframe = document.createElement("iframe");
  iframe.setAttribute("title", "Driver dossier print");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none";
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    return false;
  }
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    try {
      iframe.remove();
    } catch {
      /* ignore */
    }
  }, 60_000);
  return true;
}

/**
 * Open a printable driver dossier and trigger the browser print dialog.
 * Avoids `noopener` on window.open (which returns null and blocks writing).
 * Falls back to a hidden iframe when pop-ups are blocked.
 */
export function printDriverDossier(data: AppData, driverId: string): boolean {
  if (!driverId) return false;
  const html = renderDriverDossierHtml(data, driverId);

  const w = typeof window !== "undefined" ? window.open("", "_blank", "width=920,height=820") : null;
  if (w) {
    try {
      w.opener = null;
    } catch {
      /* ignore */
    }
    w.document.open();
    w.document.write(html);
    w.document.close();
    return true;
  }

  return printViaIframe(html);
}

export function driverDossierPdfFilename(dossier: DriverDossier, generatedAt = new Date()): string {
  return `Shaheen_Driver_Dossier_${sanitizePdfFilenamePart(dossier.name)}_${isoDateStamp(generatedAt)}.pdf`;
}

/** Premium full dossier PDF (valid + issues). */
export function buildDriverDossierPdfDoc(
  dossier: DriverDossier,
  opts?: { logoDataUrl?: string | null; generatedAt?: Date },
) {
  const generatedAt = opts?.generatedAt ?? new Date();
  const doc = createCompliancePdfDoc({ orientation: "portrait" });
  let y = drawComplianceHeader(doc, {
    title: "DRIVER DOSSIER",
    subtitle: `${dossier.name} · ID ${dossier.driverId}`,
    generatedAt,
    logoDataUrl: opts?.logoDataUrl ?? null,
  });

  y = drawComplianceSectionHead(doc, "Driver identification", y);
  complianceAutoTable(doc, {
    startY: y,
    head: [["Field", "Value"]],
    body: [
      ["Driver", dossier.name],
      ["Driver ID", dossier.driverId],
      ["CDL / License", dossier.cdl],
      ["Employment", dossier.employment],
      ["Date of Hire", dossier.dateOfHire || "—"],
      ["State", dossier.state],
      ["Phone", dossier.phone],
      ["Email", dossier.email],
    ],
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 130 } },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y) + 14;

  y = ensureSpace(doc, y, 80);
  y = drawComplianceSectionHead(doc, "Executive overview", y);
  const o = dossier.overview;
  y = drawSummaryCards(
    doc,
    [
      { label: "Critical", value: o.critical, tone: o.critical ? "danger" : "ok" },
      { label: "Expired", value: o.expired + o.appliedExpired, tone: o.expired || o.appliedExpired ? "danger" : "neutral" },
      { label: "Expiring", value: o.expiringSoon, tone: o.expiringSoon ? "warn" : "neutral" },
      { label: "Applied", value: o.applied, tone: o.applied ? "info" : "neutral" },
      { label: "Missing/Invalid", value: o.missing + o.invalid, tone: o.missing || o.invalid ? "danger" : "neutral" },
      { label: "Valid", value: o.valid, tone: "ok" },
      { label: "Unable", value: o.unable, tone: o.unable ? "warn" : "neutral" },
      { label: "Tracked", value: o.totalTracked, tone: "neutral" },
    ],
    y,
    { cols: 4 },
  );

  if (dossier.criticalIssues.length) {
    y = ensureSpace(doc, y, 50);
    y = drawComplianceSectionHead(doc, "Critical issues first", y);
    complianceAutoTable(doc, {
      startY: y,
      head: [["Section", "Item", "Status", "Expiry", "Notes"]],
      body: dossier.criticalIssues.map((l) => [
        l.section || "",
        l.label,
        l.wordStatus,
        l.expiry,
        l.notes === "—" ? "" : l.notes,
      ]),
      didParseCell: (hook) => {
        if (hook.section !== "body" || hook.column.index !== 2) return;
        const st = asPdfText(hook.cell.raw);
        if (/EXPIRED|MISSING|INVALID/i.test(st)) hook.cell.styles.textColor = [198, 40, 40];
        else if (/EXPIRING|APPLIED\+/i.test(st)) hook.cell.styles.textColor = [180, 83, 9];
        else if (/APPLIED|PENDING/i.test(st)) hook.cell.styles.textColor = [29, 78, 216];
        hook.cell.styles.fontStyle = "bold";
      },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    y = ((doc as any).lastAutoTable?.finalY ?? y) + 14;
  }

  y = ensureSpace(doc, y, 50);
  y = drawComplianceSectionHead(doc, "Full compliance (valid + issues)", y);
  complianceAutoTable(doc, {
    startY: y,
    head: [["Section", "Item", "Status", "Display", "Expiry", "Notes"]],
    body: dossier.lines.map((l) => [
      l.section || "",
      l.label,
      l.wordStatus,
      l.status,
      l.expiry,
      l.notes === "—" ? "" : l.notes,
    ]),
    styles: { fontSize: 9 },
    didParseCell: (hook) => {
      if (hook.section !== "body" || hook.column.index !== 2) return;
      hook.cell.styles.fontStyle = "bold";
    },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y) + 14;

  y = ensureSpace(doc, y, 40);
  y = drawComplianceSectionHead(doc, "Other documents", y);
  if (dossier.otherDocs.length) {
    complianceAutoTable(doc, {
      startY: y,
      head: [["Document", "Status", "Notes"]],
      body: dossier.otherDocs.map((l) => [l.label, l.wordStatus, l.notes === "—" ? "" : l.notes]),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    y = ((doc as any).lastAutoTable?.finalY ?? y) + 14;
  } else {
    y = drawWrappedParagraph(doc, "No other documents on file for this driver (blank statuses skipped).", y);
  }

  y = ensureSpace(doc, y, 40);
  y = drawComplianceSectionHead(doc, "Relevant records", y);
  if (dossier.records.length) {
    complianceAutoTable(doc, {
      startY: y,
      head: [["Source", "Document", "Status", "Expiry", "Notes"]],
      body: dossier.records.map((r) => [
        r.source,
        r.document,
        r.wordStatus,
        r.expiry,
        r.notes === "—" ? "" : r.notes,
      ]),
    });
  } else {
    y = drawWrappedParagraph(doc, "No matching extra records for this driver.", y);
  }

  finalizeCompliancePdf(doc, {
    leftNote: `Dossier · ${dossier.name}`,
  });
  return doc;
}

export function downloadDriverDossierPdf(
  data: AppData,
  driverId: string,
  opts?: { logoDataUrl?: string | null },
): boolean {
  if (!driverId) return false;
  const dossier = buildDriverDossier(data, driverId);
  const doc = buildDriverDossierPdfDoc(dossier, opts);
  doc.save(driverDossierPdfFilename(dossier));
  return true;
}
