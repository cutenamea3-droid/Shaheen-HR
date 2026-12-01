/**
 * Monthly Salary & Attendance Excel (.xlsx).
 * Base: Shaheen November template + Unpaid Leave/Absent Days after Paid Leave.
 * Editable inputs are values; payable / rates / pay columns are real Excel formulas.
 */
import ExcelJS from "exceljs";
import type { MonthlySalaryModel, MonthlySalaryRow } from "./monthly-salary-model";
import { BONUS_STATUS_OPTIONS, PROBATION_OPTIONS } from "./monthly-salary-model";

const COLS = 21; // A..U
const FIRST_DATA_ROW = 7;

const C = {
  navy: "FF1B3045",
  navy2: "FF284A63",
  ink: "FF263C51",
  blue: "FF145BA2",
  green: "FF176B56",
  white: "FFFFFFFF",
  yellow: "FFFFF1CE",
  softBlue: "FFEAF3F7",
  softCyan: "FFE4F3F6",
  softGray: "FFF5F9FC",
  alt: "FFF6F8F9",
  whiteFill: "FFFFFFFF",
  payGreen: "FFE2F3EC",
  payBlue: "FFE9F5FB",
  noteOrange: "FFFFF0DF",
  hold: "FFFCE8E6",
  pending: "FFFFF1D8",
  border: "FFBAC9D1",
};

const MONEY_FMT = '#,##0;[Red]\\(#,##0\\);\\-';
const MONEY2_FMT = '#,##0.00;[Red]\\(#,##0.00\\);\\-';
const DAY_FMT = "0.0#;[Red]\\(0.0#\\);\\-";

const HEADERS = [
  "Employee\nID",
  "Employee\nName",
  "Department /\nDesignation",
  "Basic Salary\n(PKR)",
  "Worked\nDays",
  "Paid\nLeave",
  "Unpaid Leave /\nAbsent Days",
  "Half\nDays",
  "Payable\nDays",
  "Daily Rate\n(Basic / 25)",
  "Extra\nDays",
  "OT\nHours",
  "Extra-Day\nPay (PKR)",
  "Overtime\nPay (PKR)",
  "Advance /\nDeduction",
  "Bonus\n(PKR)",
  "Bonus\nStatus",
  "Probation\nFlag",
  "SALARY\nWITHOUT BONUS",
  "SALARY\nWITH BONUS",
  "Notes / Payroll Review",
] as const;

const COL_WIDTHS: Record<number, number> = {
  1: 12,
  2: 29,
  3: 25,
  4: 18,
  5: 13,
  6: 12,
  7: 14,
  8: 12,
  9: 13,
  10: 18,
  11: 13,
  12: 12,
  13: 18,
  14: 16,
  15: 19,
  16: 17,
  17: 18,
  18: 16,
  19: 23,
  20: 20,
  21: 69,
};

function thinBorder(): Partial<ExcelJS.Borders> {
  const side: Partial<ExcelJS.Border> = { style: "thin", color: { argb: C.border } };
  return { top: side, left: side, bottom: side, right: side };
}

function fillSolid(argb: string): ExcelJS.Fill {
  return { type: "pattern", pattern: "solid", fgColor: { argb } };
}

function fontAptos(opts: { bold?: boolean; size?: number; color?: string }): Partial<ExcelJS.Font> {
  const font: Partial<ExcelJS.Font> = {
    name: "Aptos",
    size: opts.size ?? 11,
    color: { argb: opts.color ?? C.ink },
  };
  if (opts.bold) font.bold = true;
  return font;
}

type WsWithExtras = ExcelJS.Worksheet & {
  dataValidations: {
    add: (range: string, validation: ExcelJS.DataValidation) => void;
  };
};

function sheetNameFor(monthLabel: string) {
  return `${monthLabel} Salary`.slice(0, 31) || "Monthly Salary";
}

/** ExcelJS formula strings omit leading "=". Half days = H; unpaid = G (not double-deducted). */
function formulaPayableDays(r: number) {
  return `IF(OR(B${r}="",D${r}=""),"",MAX(0,MIN($D$4,E${r}+F${r}-H${r}/2)))`;
}
function formulaDailyRate(r: number) {
  return `IF(OR(B${r}="",D${r}=""),"",IFERROR(D${r}/$D$4,0))`;
}
function formulaExtraPay(r: number) {
  return `IF(OR(B${r}="",D${r}=""),"",ROUND(K${r}*$H$4,2))`;
}
function formulaOtPay(r: number) {
  return `IF(OR(B${r}="",D${r}=""),"",IFERROR(ROUND(L${r}*J${r}/$L$4,2),0))`;
}
function formulaWithoutBonus(r: number) {
  return `IF(OR(B${r}="",D${r}=""),"",ROUND(D${r}*I${r}/$D$4+M${r}+N${r}-O${r},0))`;
}
function formulaWithBonus(r: number) {
  return `IF(S${r}="","",ROUND(S${r}+IF(Q${r}="Pay Later",P${r},0),0))`;
}

export function monthlySalaryFilename(month: string) {
  const [y, m] = month.split("-").map(Number);
  const label = new Date(y!, m! - 1, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  return `Shaheen_${label.replace(/\s+/g, "_")}_Salary.xlsx`;
}

function applyHeaderBand(ws: ExcelJS.Worksheet, model: MonthlySalaryModel) {
  const monthUpper = model.monthLabel.toUpperCase();
  ws.mergeCells("A1:U1");
  ws.mergeCells("A2:U2");
  ws.mergeCells("A3:U3");
  ws.mergeCells("A4:C4");
  ws.mergeCells("E4:G4");
  ws.mergeCells("I4:K4");
  ws.mergeCells("M4:U4");
  ws.mergeCells("A5:U5");

  const a1 = ws.getCell("A1");
  a1.value = `${model.company.toUpperCase()}  |  ${monthUpper} SALARY & ATTENDANCE`;
  a1.font = fontAptos({ bold: true, size: 18, color: C.white });
  a1.fill = fillSolid(C.navy);
  a1.alignment = { horizontal: "left", vertical: "middle", wrapText: true };

  const a2 = ws.getCell("A2");
  a2.value = `DRAFT FOR REVIEW  |  ${model.regularDayCount} REGULAR DAYS / ${model.sundayCount} SUNDAYS  |  FIXED BASIC WITH PRORATION FOR PAYABLE DAYS  |  EXTRA DAYS: PKR ${model.extraDayRatePkr.toLocaleString("en-US")} EACH  |  BONUS PAID LATER`;
  a2.font = fontAptos({ bold: true, size: 11.4, color: C.white });
  a2.fill = fillSolid(C.navy2);
  a2.alignment = { horizontal: "left", vertical: "middle", wrapText: true };

  const a3 = ws.getCell("A3");
  a3.value =
    "WITHOUT BONUS = basic × (payable regular days ÷ rate days) + extra-day pay + hourly overtime − advance/deductions. Unpaid/Absent is shown separately and is NOT deducted again in Advance. WITH BONUS includes only a separate eligible bonus.";
  a3.font = fontAptos({ size: 11.1, color: C.ink });
  a3.fill = fillSolid(C.softBlue);
  a3.alignment = { horizontal: "left", vertical: "middle", wrapText: true };

  const rateLabel = ws.getCell("A4");
  rateLabel.value = `${monthUpper} RATE DAYS`;
  rateLabel.font = fontAptos({ bold: true, size: 10.8, color: C.navy2 });
  rateLabel.fill = fillSolid(C.softGray);
  rateLabel.alignment = { horizontal: "left", vertical: "middle", wrapText: true };

  const d4 = ws.getCell("D4");
  d4.value = model.rateDays;
  d4.font = fontAptos({ bold: true, size: 12.5, color: C.blue });
  d4.fill = fillSolid(C.yellow);
  d4.alignment = { horizontal: "center", vertical: "middle" };

  const e4 = ws.getCell("E4");
  e4.value = "EXTRA DAY RATE (PKR)";
  e4.font = fontAptos({ bold: true, size: 10.8, color: C.navy2 });
  e4.fill = fillSolid(C.softGray);
  e4.alignment = { horizontal: "left", vertical: "middle", wrapText: true };

  const h4 = ws.getCell("H4");
  h4.value = model.extraDayRatePkr;
  h4.font = fontAptos({ bold: true, size: 12.5, color: C.blue });
  h4.fill = fillSolid(C.yellow);
  h4.alignment = { horizontal: "center", vertical: "middle" };

  const i4 = ws.getCell("I4");
  i4.value = "NORMAL SHIFT HOURS";
  i4.font = fontAptos({ bold: true, size: 10.8, color: C.navy2 });
  i4.fill = fillSolid(C.softGray);
  i4.alignment = { horizontal: "left", vertical: "middle", wrapText: true };

  const l4 = ws.getCell("L4");
  l4.value = model.normalShiftHours;
  l4.font = fontAptos({ bold: true, size: 12.5, color: C.blue });
  l4.fill = fillSolid(C.yellow);
  l4.alignment = { horizontal: "center", vertical: "middle" };

  const m4 = ws.getCell("M4");
  m4.value =
    "EDITABLE: yellow cells / blue text. Figures are provisional until payroll & overtime are approved. Unpaid/Absent does not double-count into Advance.";
  m4.font = fontAptos({ size: 10.4, color: C.navy2 });
  m4.fill = fillSolid(C.softGray);
  m4.alignment = { horizontal: "left", vertical: "middle", wrapText: true };

  const a5 = ws.getCell("A5");
  a5.value = `HOW TO USE: Edit worked days, paid leave, unpaid/absent, half-days, additional days, OT hours, advances and bonus. "Without Bonus" is the salary payment figure; bonus is a separate later payment. LATEST PDF: Full HR Audit ${model.latestPdfStamp}. Roster ${model.rosterCount} / named records ${model.namedRecords}. Review orange notes before approval. `;
  a5.font = fontAptos({ size: 10.8, color: C.ink });
  a5.fill = fillSolid(C.softCyan);
  a5.alignment = { horizontal: "left", vertical: "middle", wrapText: true };

  for (let c = 1; c <= COLS; c++) {
    for (const row of [1, 2, 3, 4, 5]) ws.getCell(row, c).border = thinBorder();
  }

  ws.getRow(1).height = 48;
  ws.getRow(2).height = 42;
  ws.getRow(3).height = 42;
  ws.getRow(4).height = 40;
  ws.getRow(5).height = 50;
  ws.getRow(6).height = 68;
}

function applyColumnHeaders(ws: ExcelJS.Worksheet) {
  for (let c = 1; c <= COLS; c++) {
    const cell = ws.getCell(6, c);
    cell.value = HEADERS[c - 1];
    cell.font = fontAptos({ bold: true, size: 11.3, color: C.white });
    cell.fill = fillSolid(C.navy2);
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = thinBorder();
  }
}

function styleInput(cell: ExcelJS.Cell, align: "center" | "right" | "left", fmt?: string) {
  cell.font = fontAptos({ size: 11, color: C.blue });
  cell.fill = fillSolid(C.yellow);
  cell.alignment = { horizontal: align, vertical: "middle", wrapText: align === "left" };
  if (fmt) cell.numFmt = fmt;
  cell.border = thinBorder();
}

function stylePlain(
  cell: ExcelJS.Cell,
  opts: {
    bold?: boolean;
    color?: string;
    fill?: string;
    align?: "center" | "right" | "left";
    wrap?: boolean;
    fmt?: string;
    size?: number;
  },
) {
  const fontOpts: { bold?: boolean; size?: number; color?: string } = {
    size: opts.size ?? 11,
    color: opts.color ?? C.ink,
  };
  if (opts.bold) fontOpts.bold = true;
  cell.font = fontAptos(fontOpts);
  cell.fill = fillSolid(opts.fill ?? C.whiteFill);
  cell.alignment = {
    horizontal: opts.align ?? "left",
    vertical: "middle",
    wrapText: !!opts.wrap,
  };
  if (opts.fmt) cell.numFmt = opts.fmt;
  cell.border = thinBorder();
}

function writeDataRow(ws: ExcelJS.Worksheet, row: MonthlySalaryRow, excelRow: number, alt: boolean) {
  const band = alt ? C.alt : C.whiteFill;
  const r = excelRow;

  stylePlain(ws.getCell(r, 1), { fill: band, align: "center" });
  ws.getCell(r, 1).value = row.displayId;

  stylePlain(ws.getCell(r, 2), { bold: true, fill: band, align: "left", wrap: true });
  ws.getCell(r, 2).value = row.name;

  stylePlain(ws.getCell(r, 3), { fill: band, align: "left", wrap: true });
  ws.getCell(r, 3).value = row.department;

  styleInput(ws.getCell(r, 4), "right", MONEY_FMT);
  // Missing salary ≠ zero: leave blank so sheet formulas stay empty (IF D="").
  ws.getCell(r, 4).value = row.basicSalaryMissing ? null : row.basicSalaryPkr;

  styleInput(ws.getCell(r, 5), "center", DAY_FMT);
  ws.getCell(r, 5).value = row.workedDays;

  styleInput(ws.getCell(r, 6), "center", DAY_FMT);
  ws.getCell(r, 6).value = row.paidLeaveDays;

  styleInput(ws.getCell(r, 7), "center", DAY_FMT);
  ws.getCell(r, 7).value = row.unpaidAbsentDays;

  styleInput(ws.getCell(r, 8), "center", DAY_FMT);
  ws.getCell(r, 8).value = row.halfDays;

  stylePlain(ws.getCell(r, 9), { fill: band, align: "center", fmt: DAY_FMT });
  ws.getCell(r, 9).value = { formula: formulaPayableDays(r) };

  stylePlain(ws.getCell(r, 10), { fill: band, align: "right", fmt: MONEY2_FMT });
  ws.getCell(r, 10).value = { formula: formulaDailyRate(r) };

  styleInput(ws.getCell(r, 11), "center", DAY_FMT);
  ws.getCell(r, 11).value = row.extraDays;

  styleInput(ws.getCell(r, 12), "center", DAY_FMT);
  ws.getCell(r, 12).value = row.otHours;

  stylePlain(ws.getCell(r, 13), { fill: band, align: "right", fmt: MONEY_FMT });
  ws.getCell(r, 13).value = { formula: formulaExtraPay(r) };

  stylePlain(ws.getCell(r, 14), { fill: band, align: "right", fmt: MONEY_FMT });
  ws.getCell(r, 14).value = { formula: formulaOtPay(r) };

  styleInput(ws.getCell(r, 15), "right", MONEY_FMT);
  ws.getCell(r, 15).value = row.advanceDeductionPkr;

  styleInput(ws.getCell(r, 16), "right", MONEY_FMT);
  ws.getCell(r, 16).value = row.bonusPkr;

  styleInput(ws.getCell(r, 17), "center");
  ws.getCell(r, 17).value = row.bonusStatus;

  styleInput(ws.getCell(r, 18), "center");
  ws.getCell(r, 18).value = row.probation;

  stylePlain(ws.getCell(r, 19), {
    bold: true,
    color: C.green,
    fill: C.payGreen,
    align: "right",
    fmt: MONEY_FMT,
  });
  ws.getCell(r, 19).value = { formula: formulaWithoutBonus(r) };

  stylePlain(ws.getCell(r, 20), {
    bold: true,
    fill: C.payBlue,
    align: "right",
    fmt: MONEY_FMT,
  });
  ws.getCell(r, 20).value = { formula: formulaWithBonus(r) };

  const noteCell = ws.getCell(r, 21);
  stylePlain(noteCell, {
    fill: row.notes ? C.noteOrange : band,
    align: "left",
    wrap: true,
    size: 10.6,
  });
  noteCell.value = row.notes || null;

  const tall = row.notes && row.notes.length > 180 ? Math.min(320, 60 + row.notes.length * 0.35) : 58;
  ws.getRow(r).height = tall;
}

function writeTotals(ws: ExcelJS.Worksheet, first: number, last: number, model: MonthlySalaryModel) {
  const r = last + 1;
  for (let c = 1; c <= COLS; c++) {
    const cell = ws.getCell(r, c);
    cell.font = fontAptos({ bold: true, size: 11.1, color: C.white });
    cell.fill = fillSolid(C.navy2);
    cell.border = thinBorder();
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  }
  ws.getCell(r, 1).value = "TOTAL";
  ws.getCell(r, 2).value = `${model.namedRecords} RECORDS / ${model.rosterCount} ROSTER`;
  ws.getCell(r, 2).alignment = { horizontal: "left", vertical: "middle", wrapText: true };

  const sumCols = [4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 16, 19, 20];
  for (const c of sumCols) {
    const col = ws.getCell(r, c);
    const letters = "ABCDEFGHIJKLMNOPQRSTU";
    const L = letters[c - 1]!;
    col.value = { formula: `SUM(${L}${first}:${L}${last})` };
    col.alignment = {
      horizontal: [5, 6, 7, 8, 11, 12].includes(c) ? "center" : "right",
      vertical: "middle",
      wrapText: true,
    };
    if ([4, 13, 14, 15, 16, 19, 20].includes(c)) col.numFmt = MONEY_FMT;
  }
  ws.getRow(r).height = 76;
}

function applyValidations(ws: ExcelJS.Worksheet, first: number, last: number) {
  const sheet = ws as WsWithExtras;
  sheet.dataValidations.add(`Q${first}:Q${last}`, {
    type: "list",
    allowBlank: true,
    formulae: [`"${BONUS_STATUS_OPTIONS.join(",")}"`],
    showErrorMessage: true,
  });
  sheet.dataValidations.add(`R${first}:R${last}`, {
    type: "list",
    allowBlank: true,
    formulae: [`"${PROBATION_OPTIONS.join(",")}"`],
    showErrorMessage: true,
  });
  sheet.dataValidations.add("D4", {
    type: "decimal",
    operator: "between",
    formulae: [1, 31],
    allowBlank: false,
  });
  sheet.dataValidations.add("H4", {
    type: "decimal",
    operator: "between",
    formulae: [0, 100000],
    allowBlank: false,
  });
  sheet.dataValidations.add("L4", {
    type: "decimal",
    operator: "between",
    formulae: [1, 24],
    allowBlank: false,
  });
  sheet.dataValidations.add(`D${first}:D${last}`, {
    type: "decimal",
    operator: "between",
    formulae: [0, 10000000],
    allowBlank: true,
  });
  sheet.dataValidations.add(`O${first}:P${last}`, {
    type: "decimal",
    operator: "between",
    formulae: [0, 10000000],
    allowBlank: true,
  });
  sheet.dataValidations.add(`E${first}:H${last}`, {
    type: "decimal",
    operator: "between",
    formulae: [0, 31],
    allowBlank: true,
  });
  sheet.dataValidations.add(`K${first}:K${last}`, {
    type: "decimal",
    operator: "between",
    formulae: [0, 31],
    allowBlank: true,
  });
  sheet.dataValidations.add(`L${first}:L${last}`, {
    type: "decimal",
    operator: "between",
    formulae: [0, 744],
    allowBlank: true,
  });
}

function applyConditionalFormatting(ws: ExcelJS.Worksheet, first: number, last: number) {
  ws.addConditionalFormatting({
    ref: `I${first}:I${last}`,
    rules: [
      {
        type: "cellIs",
        operator: "lessThan",
        formulae: ["$D$4"],
        priority: 1,
        style: { fill: fillSolid(C.noteOrange) },
      },
    ],
  });
  ws.addConditionalFormatting({
    ref: `Q${first}:Q${last}`,
    rules: [
      {
        type: "expression",
        formulae: [`Q${first}="Hold"`],
        priority: 1,
        style: { fill: fillSolid(C.hold) },
      },
      {
        type: "expression",
        formulae: [`Q${first}="Pending"`],
        priority: 2,
        style: { fill: fillSolid(C.pending) },
      },
    ],
  });
  ws.addConditionalFormatting({
    ref: `R${first}:R${last}`,
    rules: [
      {
        type: "expression",
        formulae: [`R${first}="Yes"`],
        priority: 1,
        style: { fill: fillSolid(C.pending) },
      },
    ],
  });
}

export async function buildMonthlySalaryWorkbook(
  model: MonthlySalaryModel,
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Shaheen HR Admin";
  wb.created = new Date();
  const ws = wb.addWorksheet(sheetNameFor(model.monthLabel), {
    views: [{ state: "normal", zoomScale: 80, showGridLines: true }],
    pageSetup: {
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9,
    },
  });

  for (let c = 1; c <= COLS; c++) {
    ws.getColumn(c).width = COL_WIDTHS[c] ?? 12;
  }

  applyHeaderBand(ws, model);
  applyColumnHeaders(ws);

  const rows = Array.isArray(model.rows) ? model.rows : [];
  const n = Math.max(rows.length, 1);
  const first = FIRST_DATA_ROW;
  const last = FIRST_DATA_ROW + n - 1;

  if (rows.length === 0) {
    writeDataRow(
      ws,
      {
        employeeId: "",
        displayId: "",
        name: "",
        department: "",
        basicSalaryPkr: 0,
        basicSalaryMissing: true,
        basicSalarySource: "missing",
        workedDays: 0,
        paidLeaveDays: 0,
        unpaidAbsentDays: 0,
        halfDays: 0,
        paidHalfDays: 0,
        extraDays: 0,
        otHours: 0,
        advanceDeductionPkr: 0,
        bonusPkr: 0,
        bonusStatus: "Pending",
        probation: "No",
        notes: "No named attendance records for this month.",
        adjustmentReason: "",
        additionalDayClass: "none",
        payableDays: 0,
        dailyRatePkr: 0,
        extraDayPayPkr: 0,
        otPayPkr: 0,
        salaryWithoutBonusPkr: 0,
        salaryWithBonusPkr: 0,
        hasAdjustment: false,
      },
      first,
      false,
    );
  } else {
    rows.forEach((row, i) => writeDataRow(ws, row, first + i, i % 2 === 1));
  }

  writeTotals(ws, first, last, model);
  applyValidations(ws, first, last);
  applyConditionalFormatting(ws, first, last);
  ws.pageSetup.printArea = `A1:U${last + 1}`;

  return wb;
}

export async function monthlySalaryWorkbookBuffer(model: MonthlySalaryModel): Promise<ArrayBuffer> {
  const wb = await buildMonthlySalaryWorkbook(model);
  const buf = await wb.xlsx.writeBuffer();
  return buf as ArrayBuffer;
}

export async function downloadMonthlySalaryExcel(model: MonthlySalaryModel, filename?: string) {
  const buf = await monthlySalaryWorkbookBuffer(model);
  const blob = new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename || monthlySalaryFilename(model.month);
  a.click();
  URL.revokeObjectURL(a.href);
}

export const MONTHLY_SALARY_FORMULAS = {
  payableDays: formulaPayableDays,
  dailyRate: formulaDailyRate,
  extraPay: formulaExtraPay,
  otPay: formulaOtPay,
  withoutBonus: formulaWithoutBonus,
  withBonus: formulaWithBonus,
  headers: HEADERS,
  firstDataRow: FIRST_DATA_ROW,
  cols: COLS,
};
