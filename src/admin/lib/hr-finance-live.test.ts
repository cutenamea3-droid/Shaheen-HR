import { beforeEach, describe, expect, it } from "vitest";
import { useEmployeeFinanceLive } from "./employee-finance-live";
import { exportHrFinanceBlob, importHrFinanceBlob } from "./hr-finance-sync";
import { healHrFinanceBlob } from "./hr-finance-blob";
import { useBonusStore } from "./bonus-store";
import { useOtApprovalStore } from "./ot-approval";
import { HR_SYNC_KEYS } from "./hr-sync-protect";

describe("live finance persistence (hrFinance)", () => {
  beforeEach(() => {
    useEmployeeFinanceLive.getState().resetLive();
    useBonusStore.getState().resetBonuses();
    useOtApprovalStore.getState().resetApprovals();
  });

  it("persists salary due + masked banking without accountRef in cloud blob", () => {
    const live = useEmployeeFinanceLive.getState();
    expect(live.upsertPaymentDue("emp1", "2026-11", 150000).ok).toBe(true);
    expect(
      live.addBankingChange({
        employeeId: "emp1",
        institutionId: "habib",
        accountTitle: "Emp One",
        accountRef: "PK13HABB0000001234567001",
        isIban: true,
        effectiveFrom: "2026-11-01",
      }).ok,
    ).toBe(true);

    const blob = exportHrFinanceBlob();
    expect(blob.payments.some((p) => p.employeeId === "emp1" && p.amountDuePkr === 150000)).toBe(true);
    expect(blob.banking[0]?.accountLast4).toBe("7001");
    expect(JSON.stringify(blob)).not.toMatch(/PK13HABB0000001234567001/);
    expect(JSON.stringify(blob)).not.toContain("accountRef");

    useEmployeeFinanceLive.getState().resetLive();
    importHrFinanceBlob(blob);
    const after = useEmployeeFinanceLive.getState();
    expect(after.paymentsForMonth("2026-11")[0]?.amountDuePkr).toBe(150000);
    expect(after.currentBanking("emp1")?.accountLast4).toBe("7001");
    // Full IBAN was session-only — not restored from cloud.
    expect(after.getRevealedPlaintext(after.currentBanking("emp1")!.id)).toBeUndefined();
  });

  it("heals corrupt finance blobs and strips leaked accountRef", () => {
    const healed = healHrFinanceBlob({
      version: 1,
      banking: [
        {
          id: "b1",
          employeeId: "e",
          institutionId: "x",
          accountTitle: "T",
          accountLast4: "9999",
          accountRef: "SHOULD_NOT_KEEP",
          isIban: false,
          effectiveFrom: "2026-01-01",
          supersededAt: null,
          note: "",
        },
      ],
      payments: null,
      otApprovals: { bad: null },
    });
    expect(healed.banking).toHaveLength(1);
    expect((healed.banking[0] as { accountRef?: string }).accountRef).toBeUndefined();
    expect(healed.payments).toEqual([]);
  });

  it("syncs bonuses + OT approvals under hrFinance key only", () => {
    useBonusStore.getState().upsertBonus("e1", "2026-11", 5000, "fest");
    useOtApprovalStore.getState().ensureCandidate({
      employeeId: "e1",
      date: "2026-11-04",
      kind: "overtime",
      minutes: 60,
    });
    const blob = exportHrFinanceBlob();
    expect(blob.bonuses[0]?.amountPkr).toBe(5000);
    expect(Object.values(blob.otApprovals)[0]?.minutes).toBe(60);
    expect(HR_SYNC_KEYS).toContain("hrFinance");
    expect(HR_SYNC_KEYS).not.toContain("bonuses" as never);
  });
});
