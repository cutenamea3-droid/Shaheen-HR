/**
 * Per-driver Compliance Issues report model + premium PDF.
 * Scoped strictly by stable driverId. Applied ≠ Valid. Temp notes = reminders only.
 */
import {
  analyzeRow,
  isExpiredIssue,
  isMissingIssue,
  issueUrgencyRank,
  sortIssuesWorstFirst,
  type Issue,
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
import { collectTempNotes } from "./driver-meta";
import { buildDriverDossier, type DossierLine } from "./driver-dossier";
import {
  dossierWordStatus,
  isActionableWordStatus,
  wordStatusUrgency,
} from "./dossier-status";
import { PLAN_LEAD_RULES, suggestPlanForCell } from "./plan-dates";
import { SECTIONS, cellsOf, headersOf, type AppData } from "./sections";
import { primaryRowForDriver } from "./driver-selectors";

export type IssueBucket =
  | "expired"
  | "missing_invalid"
  | "expiring"
  | "applied"
  | "other"
  | "reminders";

export type DriverIssueItem = {
  id: string;
  sectionId: string;
  sectionTitle: string;
  document: string;
  label: string;
  wordStatus: ComplianceWordStatus;
  bucket: IssueBucket;
  expiry: string;
  notes: string;
  /** From analyzeRow when present. */
  issueLabel?: string;
};

export type DriverIssuesSuggestion = {
  document: string;
  text: string;
};

export type DriverIssuesReport = {
  driverId: string;
  driverName: string;
  generatedAt: Date;
  /** Unique actionable issues (no double-count). */
  issues: DriverIssueItem[];
  summary: Record<IssueBucket, number>;
  applied: DriverIssueItem[];
  notesPlans: { section: string; text: string }[];
  tempNotes: { section: string; text: string }[];
  suggestions: DriverIssuesSuggestion[];
  hasIssues: boolean;
};

function bucketFor(word: ComplianceWordStatus, issue?: Issue): IssueBucket {
  if (word === "EXPIRED" || word === "APPLIED+EXPIRED") return "expired";
  if (word === "MISSING" || word === "INVALID") return "missing_invalid";
  if (word === "EXPIRING SOON") return "expiring";
  if (word === "APPLIED" || word === "PENDING") return "applied";
  if (issue) {
    if (isExpiredIssue(issue)) return "expired";
    if (isMissingIssue(issue)) return "missing_invalid";
    if (issue.tone === "warn") return "expiring";
    if (/applied/i.test(issue.label)) return "applied";
  }
  return "other";
}

function bucketRank(b: IssueBucket): number {
  switch (b) {
    case "expired":
      return 0;
    case "missing_invalid":
      return 1;
    case "expiring":
      return 2;
    case "applied":
      return 3;
    case "other":
      return 4;
    case "reminders":
      return 5;
    default:
      return 6;
  }
}

function lineToIssue(line: DossierLine, sectionFallback: string): DriverIssueItem | null {
  const word = (line.wordStatus ??
    dossierWordStatus({
      statusRaw: line.status,
      expiryRaw: line.expiry === "—" ? "" : line.expiry,
    })) as ComplianceWordStatus;
  if (!isActionableWordStatus(word) && word !== "APPLIED" && word !== "PENDING") {
    // Only actionable (or Applied) items belong in Issues PDF detail.
    if (word === "VALID" || word === "N/A") return null;
  }
  if (!isActionableWordStatus(word)) return null;
  const section = line.section || sectionFallback;
  return {
    id: `${section}:${line.label}:${word}`,
    sectionId: section.toLowerCase().replace(/\s+/g, "_"),
    sectionTitle: section,
    document: line.label,
    label: `${line.label}: ${word}`,
    wordStatus: word,
    bucket: bucketFor(word),
    expiry: line.expiry || "—",
    notes: line.notes || "—",
  };
}

/**
 * Build unique issues for one driverId — never mixes another driver's rows.
 */
export function buildDriverIssuesReport(data: AppData, driverId: string): DriverIssuesReport {
  const dossier = buildDriverDossier(data, driverId);
  const seen = new Set<string>();
  const issues: DriverIssueItem[] = [];

  const normDoc = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  const pushUnique = (item: DriverIssueItem | null) => {
    if (!item) return;
    // Dedup by document + bucket so dossier badges and analyzeRow labels don't double-count.
    const key = `${normDoc(item.document)}|${item.bucket}|${item.wordStatus}`;
    if (seen.has(key)) return;
    // Also collapse when the same document already has any issue of same urgency family.
    for (const existing of issues) {
      if (normDoc(existing.document) === normDoc(item.document) && existing.bucket === item.bucket) {
        // Prefer richer analyzeRow detail when dossier item is thinner.
        if (!existing.issueLabel && item.issueLabel) {
          existing.issueLabel = item.issueLabel;
          existing.label = item.label;
        }
        return;
      }
    }
    seen.add(key);
    issues.push(item);
  };

  // Primary: dossier lines with word badges (full compliance items that are actionable).
  for (const line of dossier.lines) {
    if (line.label === "Other Documents (summary)") continue;
    pushUnique(lineToIssue(line, line.section || "Compliance"));
  }
  for (const line of dossier.otherDocs) {
    pushUnique(lineToIssue(line, "Other Docs"));
  }

  // Supplement with analyzeRow issues so alert timing / labels stay aligned.
  for (const def of SECTIONS) {
    if (def.id === "inactive" || def.id === "info") continue;
    const row = primaryRowForDriver(data, def.id, driverId);
    if (!row) continue;
    const sec = data.sections[def.id];
    const { issues: rowIssues } = analyzeRow(def, headersOf(sec), row);
    for (const issue of sortIssuesWorstFirst(rowIssues)) {
      if (issue.tone === "note") continue; // notes handled separately
      const lab = asPdfText(issue.label);
      const word: ComplianceWordStatus = isExpiredIssue(issue)
        ? "EXPIRED"
        : isMissingIssue(issue)
          ? /invalid/i.test(lab)
            ? "INVALID"
            : "MISSING"
          : /applied/i.test(lab) && /expired/i.test(lab)
            ? "APPLIED+EXPIRED"
            : /applied/i.test(lab)
              ? "APPLIED"
              : issue.tone === "warn"
                ? "EXPIRING SOON"
                : "PENDING";
      pushUnique({
        id: `${def.id}:${issue.col}:${lab}`,
        sectionId: def.id,
        sectionTitle: def.title,
        document: lab.split(":")[0]?.trim() || def.short,
        label: lab,
        wordStatus: word,
        bucket: bucketFor(word, issue),
        expiry: "—",
        notes: "—",
        issueLabel: lab,
      });
    }
  }

  issues.sort((a, b) => {
    const br = bucketRank(a.bucket) - bucketRank(b.bucket);
    if (br) return br;
    const wr = wordStatusUrgency(a.wordStatus) - wordStatusUrgency(b.wordStatus);
    if (wr) return wr;
    return a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
  });

  const summary: Record<IssueBucket, number> = {
    expired: 0,
    missing_invalid: 0,
    expiring: 0,
    applied: 0,
    other: 0,
    reminders: 0,
  };
  for (const i of issues) summary[i.bucket]++;

  const applied = issues.filter((i) => i.bucket === "applied" || i.wordStatus === "APPLIED+EXPIRED");

  // Notes / Future Plans (relevant only)
  const notesPlans: { section: string; text: string }[] = [];
  for (const def of SECTIONS) {
    if (def.id === "inactive" || def.id === "info") continue;
    const row = primaryRowForDriver(data, def.id, driverId);
    if (!row) continue;
    const cells = cellsOf(row);
    def.types.forEach((t, i) => {
      if (t !== "plan" && t !== "note") return;
      const text = (cells[i] ?? "").trim();
      if (!text) return;
      const hdr = headersOf(data.sections[def.id])[i] || (t === "plan" ? "Future Plan" : "Notes");
      notesPlans.push({ section: `${def.title} · ${hdr}`, text });
    });
  }

  const tempNotes = collectTempNotes(data, driverId).map((t) => ({
    section: t.sectionTitle,
    text: t.text,
  }));
  summary.reminders = tempNotes.length;

  // Recommended next actions — labeled suggestions (never auto-writes).
  const suggestions: DriverIssuesSuggestion[] = [];
  for (const rule of PLAN_LEAD_RULES) {
    const row = primaryRowForDriver(data, rule.sectionId, driverId);
    if (!row) continue;
    const suggestion = suggestPlanForCell(rule.sectionId, rule.planCol, row);
    if (!suggestion?.available || !suggestion.text) continue;
    // Only surface suggestions when there is a related actionable issue.
    const related = issues.some(
      (i) =>
        i.sectionId === rule.sectionId ||
        i.document.toLowerCase().includes(rule.docLabel.toLowerCase().slice(0, 8)),
    );
    if (!related) continue;
    suggestions.push({ document: rule.docLabel, text: suggestion.text });
  }

  return {
    driverId,
    driverName: dossier.name,
    generatedAt: new Date(),
    issues,
    summary,
    applied,
    notesPlans,
    tempNotes,
    suggestions,
    hasIssues: issues.length > 0,
  };
}

export function driverIssuesPdfFilename(report: DriverIssuesReport): string {
  return `Shaheen_Driver_Issues_${sanitizePdfFilenamePart(report.driverName)}_${isoDateStamp(report.generatedAt)}.pdf`;
}

/** Build premium Issues PDF (does not save). */
export function buildDriverIssuesPdfDoc(
  report: DriverIssuesReport,
  opts?: { logoDataUrl?: string | null },
) {
  const doc = createCompliancePdfDoc({ orientation: "portrait" });
  let y = drawComplianceHeader(doc, {
    title: "DRIVER COMPLIANCE ISSUES REPORT",
    subtitle: `${report.driverName} · ID ${report.driverId}`,
    generatedAt: report.generatedAt,
    logoDataUrl: opts?.logoDataUrl ?? null,
  });

  if (!report.hasIssues) {
    y = drawComplianceSectionHead(doc, "Status", y);
    y = drawSummaryCards(
      doc,
      [
        { label: "Actionable issues", value: 0, tone: "ok" },
        { label: "Reminders", value: report.tempNotes.length, tone: "info" },
      ],
      y,
      { cols: 2 },
    );
    y = drawWrappedParagraph(
      doc,
      "No actionable compliance issues for this driver right now. Keep monitoring expirations and Applied items — Applied is not the same as Valid.",
      y,
      { fontSize: 10.5 },
    );
    if (report.tempNotes.length) {
      y = ensureSpace(doc, y, 40);
      y = drawComplianceSectionHead(doc, "Reminders — Not Compliance Violations", y);
      for (const n of report.tempNotes) {
        y = drawWrappedParagraph(doc, `${n.section}: ${n.text}`, y, { fontSize: 9.5 });
      }
    }
    finalizeCompliancePdf(doc, {
      leftNote: `Issues · ${report.driverName}`,
    });
    return doc;
  }

  y = drawComplianceSectionHead(doc, "Issue summary (unique)", y);
  y = drawSummaryCards(
    doc,
    [
      { label: "Expired", value: report.summary.expired, tone: report.summary.expired ? "danger" : "neutral" },
      {
        label: "Missing / Invalid",
        value: report.summary.missing_invalid,
        tone: report.summary.missing_invalid ? "danger" : "neutral",
      },
      {
        label: "Expiring soon",
        value: report.summary.expiring,
        tone: report.summary.expiring ? "warn" : "neutral",
      },
      {
        label: "Applied",
        value: report.summary.applied,
        tone: report.summary.applied ? "info" : "neutral",
      },
    ],
    y,
    { cols: 4 },
  );
  y = drawWrappedParagraph(
    doc,
    `Total unique actionable issues: ${report.issues.length}. Applied ≠ Valid. Counts do not double-count the same document.`,
    y,
    { fontSize: 9, color: [90, 108, 102] },
  );

  y = ensureSpace(doc, y, 60);
  y = drawComplianceSectionHead(doc, "Detailed actionable issues", y);

  const body = report.issues.map((i) => [
    i.sectionTitle,
    i.document,
    i.wordStatus,
    i.expiry,
    i.issueLabel || i.label,
    i.notes === "—" ? "" : i.notes,
  ]);

  complianceAutoTable(doc, {
    startY: y,
    head: [["Section", "Document", "Status", "Expiry", "Detail", "Notes"]],
    body,
    columnStyles: {
      0: { cellWidth: 72 },
      1: { cellWidth: 90 },
      2: { cellWidth: 78, fontStyle: "bold" },
      3: { cellWidth: 70 },
      4: { cellWidth: 120 },
      5: { cellWidth: "auto" as unknown as number },
    },
    didParseCell: (hook) => {
      if (hook.section !== "body" || hook.column.index !== 2) return;
      const st = asPdfText(hook.cell.raw).toUpperCase();
      if (st.includes("EXPIRED") || st === "MISSING" || st === "INVALID") {
        hook.cell.styles.textColor = [198, 40, 40];
        hook.cell.styles.fontStyle = "bold";
      } else if (st.includes("EXPIRING") || st.includes("APPLIED+")) {
        hook.cell.styles.textColor = [180, 83, 9];
        hook.cell.styles.fontStyle = "bold";
      } else if (st.includes("APPLIED") || st === "PENDING") {
        hook.cell.styles.textColor = [29, 78, 216];
        hook.cell.styles.fontStyle = "bold";
      }
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y) + 18;

  if (report.applied.length) {
    y = ensureSpace(doc, y, 50);
    y = drawComplianceSectionHead(doc, "Applied (not Valid)", y);
    y = drawWrappedParagraph(
      doc,
      "Items below are Application-in-progress. Applied never means Valid or Renewed. APPLIED+EXPIRED means the prior credential expired while Applied is still open.",
      y,
      { fontSize: 9 },
    );
    complianceAutoTable(doc, {
      startY: y,
      head: [["Document", "Status", "Detail"]],
      body: report.applied.map((a) => [a.document, a.wordStatus, a.issueLabel || a.label]),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    y = ((doc as any).lastAutoTable?.finalY ?? y) + 16;
  }

  if (report.notesPlans.length) {
    y = ensureSpace(doc, y, 40);
    y = drawComplianceSectionHead(doc, "Notes / Future Plans", y);
    for (const n of report.notesPlans) {
      y = drawWrappedParagraph(doc, `${n.section}: ${n.text}`, y, { fontSize: 9.5 });
    }
  }

  if (report.tempNotes.length) {
    y = ensureSpace(doc, y, 40);
    y = drawComplianceSectionHead(doc, "Reminders — Not Compliance Violations", y);
    y = drawWrappedParagraph(
      doc,
      "Temporary notes are operational reminders only. They never count as compliance violations or alert issues.",
      y,
      { fontSize: 9 },
    );
    for (const n of report.tempNotes) {
      y = drawWrappedParagraph(doc, `${n.section}: ${n.text}`, y, { fontSize: 9.5 });
    }
  }

  if (report.suggestions.length) {
    y = ensureSpace(doc, y, 40);
    y = drawComplianceSectionHead(doc, "Recommended next actions (suggestions)", y);
    y = drawWrappedParagraph(
      doc,
      "These are calendar suggestions only — they do not change stored data.",
      y,
      { fontSize: 9 },
    );
    for (const s of report.suggestions) {
      y = drawWrappedParagraph(doc, `${s.document}: ${s.text}`, y, { fontSize: 9.5 });
    }
  }

  finalizeCompliancePdf(doc, {
    leftNote: `Issues · ${report.driverName}`,
  });
  return doc;
}

export function downloadDriverIssuesPdf(
  data: AppData,
  driverId: string,
  opts?: { logoDataUrl?: string | null },
): boolean {
  if (!driverId) return false;
  const report = buildDriverIssuesReport(data, driverId);
  const doc = buildDriverIssuesPdfDoc(report, opts);
  doc.save(driverIssuesPdfFilename(report));
  return true;
}

/** Urgency helper exported for tests. */
export function issueSortUsesUrgency(a: Issue, b: Issue) {
  return issueUrgencyRank(a) - issueUrgencyRank(b);
}
