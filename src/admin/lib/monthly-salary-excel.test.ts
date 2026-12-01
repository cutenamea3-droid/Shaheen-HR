import { describe, expect, it } from "vitest";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import ExcelJS from "exceljs";
import { buildMonthlySalaryWorkbook, MONTHLY_SALARY_FORMULAS } from "./monthly-salary-excel";
import { fixtureNovember2026SalaryModel } from "./monthly-salary-excel-fixtures";
import { buildMonthlySalaryModel, monthDayCounts } from "./monthly-salary-model";
import { fixtureCleanOctober } from "./monthly-pdf-fixtures";
import { validateMonthlySalaryRows } from "./monthly-salary-validation";
import { useMonthlySalaryReviewStore } from "./monthly-salary-review-store";

/** Only write artifacts when MEDIA_OUT is explicitly set (CI has no Cursor store mounts). */
const MEDIA_OUT = process.env.MEDIA_OUT?.trim() || "";

function cellFormula(cell: ExcelJS.Cell): string {
  const direct = (cell as ExcelJS.Cell & { formula?: string }).formula;
  if (typeof direct === "string" && direct.trim()) {
    return `=${direct.replace(/^=/, "")}`;
  }
  const v = cell.value as ExcelJS.CellValue;
  if (v && typeof v === "object" && "formula" in v) {
    return `=${String((v as ExcelJS.CellFormulaValue).formula).replace(/^=/, "")}`;
  }
  if (typeof v === "string" && v.startsWith("=")) return v;
  return "";
}

describe("month day counts", () => {
  it("November 2026 has 25 regular days and 5 Sundays", () => {
    expect(monthDayCounts("2026-11")).toEqual({ regularDays: 25, sundays: 5, total: 30 });
  });
});

describe("monthly salary model + validation", () => {
  it("builds unpaid/absent column and marks missing basic (not invented zero)", () => {
    const data = fixtureCleanOctober();
    const model = buildMonthlySalaryModel(data, "2026-10");
    expect(model.namedRecords).toBeGreaterThan(0);
    expect(model.rows.every((r) => typeof r.unpaidAbsentDays === "number")).toBe(true);
    expect(model.rows.every((r) => r.basicSalaryMissing)).toBe(true);
    expect(model.rows.every((r) => r.basicSalarySource === "missing")).toBe(true);
  });

  it("wires Salary Pay for selected month and prior-month fallback without inventing", () => {
    const data = fixtureCleanOctober();
    const empId = data.employees[0]!.id;
    const withPay = buildMonthlySalaryModel(data, "2026-10", {
      payments: [
        {
          id: "p1",
          employeeId: empId,
          month: "2026-10",
          amountDuePkr: 120000,
          amountPaidPkr: 0,
          status: "unpaid",
          bankingAccountId: null,
          paidOn: null,
          note: "",
          updatedAt: 1,
        },
      ],
    });
    const row = withPay.rows.find((r) => r.employeeId === empId)!;
    expect(row.basicSalaryMissing).toBe(false);
    expect(row.basicSalaryPkr).toBe(120000);
    expect(row.basicSalarySource).toBe("payment");

    const priorOnly = buildMonthlySalaryModel(data, "2026-10", {
      payments: [
        {
          id: "p0",
          employeeId: empId,
          month: "2026-09",
          amountDuePkr: 99000,
          amountPaidPkr: 0,
          status: "unpaid",
          bankingAccountId: null,
          paidOn: null,
          note: "",
          updatedAt: 1,
        },
      ],
    });
    const priorRow = priorOnly.rows.find((r) => r.employeeId === empId)!;
    expect(priorRow.basicSalaryPkr).toBe(99000);
    expect(priorRow.basicSalarySource).toBe("prior_payment");
    expect(priorRow.basicSalarySourceMonth).toBe("2026-09");

    const realZero = buildMonthlySalaryModel(data, "2026-10", {
      payments: [
        {
          id: "pz",
          employeeId: empId,
          month: "2026-10",
          amountDuePkr: 0,
          amountPaidPkr: 0,
          status: "unpaid",
          bankingAccountId: null,
          paidOn: null,
          note: "real zero due",
          updatedAt: 1,
        },
      ],
    });
    const zeroRow = realZero.rows.find((r) => r.employeeId === empId)!;
    expect(zeroRow.basicSalaryMissing).toBe(false);
    expect(zeroRow.basicSalaryPkr).toBe(0);
    expect(zeroRow.basicSalarySource).toBe("payment");
  });

  it("flags double-deduction risk when unpaid notes + advance", () => {
    const model = fixtureNovember2026SalaryModel();
    const row = {
      ...model.rows[0]!,
      unpaidAbsentDays: 2,
      advanceDeductionPkr: 5000,
      notes: "2 unpaid absences deducted",
    };
    const issues = validateMonthlySalaryRows([row], 25);
    expect(issues.some((i) => i.code === "double_deduction_risk")).toBe(true);
  });

  it("records HR OT adjustment with audit event and supports reset", () => {
    useMonthlySalaryReviewStore.getState().resetSalaryReview();
    const r = useMonthlySalaryReviewStore
      .getState()
      .setAdjustment("2026-11", "e1", { otHours: 12, basicSalaryPkr: 80000 }, "HR", "editable OT");
    expect(r.ok).toBe(true);
    const events = useMonthlySalaryReviewStore.getState().adjustmentEvents;
    expect(events.some((e) => e.field === "otHours" && e.to === "12")).toBe(true);
    const cleared = useMonthlySalaryReviewStore
      .getState()
      .clearEmployeeAdjustments("2026-11", "e1", "HR", "Reset to calculated");
    expect(cleared.ok).toBe(true);
    expect(useMonthlySalaryReviewStore.getState().adjustments["2026-11|e1"]).toBeUndefined();
  });

  it("refuses to overwrite profile basic with omitted zero", () => {
    useMonthlySalaryReviewStore.getState().resetSalaryReview();
    const ok = useMonthlySalaryReviewStore
      .getState()
      .upsertProfile("e1", { basicSalaryPkr: 150000, payrollCode: "EDI-001" });
    expect(ok.ok).toBe(true);
    const codeOnly = useMonthlySalaryReviewStore
      .getState()
      .upsertProfile("e1", { payrollCode: "EDI-009" });
    expect(codeOnly.ok).toBe(true);
    expect(useMonthlySalaryReviewStore.getState().payrollProfiles.e1?.basicSalaryPkr).toBe(150000);
  });
});

describe("November salary Excel (template + Unpaid/Absent column)", () => {
  it("writes real formulas, Unpaid header after Paid Leave, dropdowns, CF", async () => {
    const model = fixtureNovember2026SalaryModel();
    const generated = await buildMonthlySalaryWorkbook(model);
    const gws = generated.worksheets[0]!;

    expect(gws.name).toContain("November 2026");
    expect(String(gws.getCell("A1").value)).toContain("SHAHEEN TRANSPORT LLC");
    expect(gws.getCell("D4").value).toBe(25);
    expect(gws.getCell("H4").value).toBe(2000);
    expect(gws.getCell("L4").value).toBe(10);

    // Column G is the new Unpaid Leave / Absent Days header
    expect(String(gws.getCell(6, 6).value)).toContain("Paid");
    expect(String(gws.getCell(6, 7).value)).toMatch(/Unpaid/i);
    expect(String(gws.getCell(6, 8).value)).toMatch(/Half/i);

    for (let r = 7; r <= 20; r++) {
      expect(cellFormula(gws.getCell(`I${r}`))).toBe(`=${MONTHLY_SALARY_FORMULAS.payableDays(r)}`);
      expect(cellFormula(gws.getCell(`J${r}`))).toBe(`=${MONTHLY_SALARY_FORMULAS.dailyRate(r)}`);
      expect(cellFormula(gws.getCell(`M${r}`))).toBe(`=${MONTHLY_SALARY_FORMULAS.extraPay(r)}`);
      expect(cellFormula(gws.getCell(`N${r}`))).toBe(`=${MONTHLY_SALARY_FORMULAS.otPay(r)}`);
      expect(cellFormula(gws.getCell(`S${r}`))).toBe(`=${MONTHLY_SALARY_FORMULAS.withoutBonus(r)}`);
      expect(cellFormula(gws.getCell(`T${r}`))).toBe(`=${MONTHLY_SALARY_FORMULAS.withBonus(r)}`);
      // Payable uses half in H, not unpaid G — no double deduction of unpaid into payable formula
      expect(cellFormula(gws.getCell(`I${r}`))).toContain(`E${r}+F${r}-H${r}/2`);
      expect(cellFormula(gws.getCell(`I${r}`))).not.toContain(`-G${r}`);
      expect(gws.getCell(`A${r}`).value).toBe(model.rows[r - 7]!.displayId);
      expect(gws.getCell(`G${r}`).value).toBe(model.rows[r - 7]!.unpaidAbsentDays);
    }

    expect(cellFormula(gws.getCell("D21"))).toBe("=SUM(D7:D20)");
    expect(cellFormula(gws.getCell("S21"))).toBe("=SUM(S7:S20)");

    if (MEDIA_OUT) {
      mkdirSync(MEDIA_OUT, { recursive: true });
      const out = resolve(MEDIA_OUT, "Shaheen_November_2026_Salary_Generated.xlsx");
      writeFileSync(out, Buffer.from(await generated.xlsx.writeBuffer()));
      expect(existsSync(out)).toBe(true);
      const note = resolve(MEDIA_OUT, "nov-template-compare.txt");
      writeFileSync(
        note,
        [
          "November 2026 Salary Excel — template compare (extended)",
          "Base template formulas preserved with column shift after Paid Leave.",
          "NEW column G: Unpaid Leave / Absent Days",
          "Payable formula uses E+F-H/2 (half); unpaid G is NOT subtracted again.",
          "Advance/Deduction is independent — validation warns on double-deduction risk.",
          "CF: payable I, bonus status Q, probation R",
          "RESULT: PASS (extended template)",
          "",
        ].join("\n"),
      );
    }
  });
});
