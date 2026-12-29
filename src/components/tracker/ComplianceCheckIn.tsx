import { AccountabilityCenter } from "@/components/accountability/AccountabilityCenter";
import { createAccountRepository } from "@/lib/accountability/repository";
import { driverSources } from "@/lib/accountability/driver-sources";
import type { AccountData } from "@/lib/accountability/model";
import { supabase } from "@/integrations/supabase/client";
import { isPreviewIsolated } from "@/lib/preview-isolated";
import { useCallback, useMemo } from "react";
import { useNavigate } from "@tanstack/react-router";
import { DashboardCheckIn, type CheckInQuestion } from "@/components/DashboardCheckIn";
import { collectSmartAlerts, type SmartAlert } from "@/lib/alerts";
import { isNewDriver } from "@/lib/driver-meta";
import { allComplianceDriverIds } from "@/lib/driver-selectors";
import { driverEmploymentStatus, type AppData } from "@/lib/sections";

const repository = createAccountRepository(supabase, "driver");

export function ComplianceCheckIn({ accountId, data, pageTarget, viewOnly }: {
  accountId: string; data: AppData; pageTarget: HTMLElement | null; viewOnly: boolean;
}) {
  const navigate = useNavigate();
  const questions = useMemo(() => {
    const newIds = allComplianceDriverIds(data).filter(
      (id) => isNewDriver(data, id) && driverEmploymentStatus(data, id) !== "Inactive",
    );
    const drivers = new Map<string, SmartAlert[]>();
    for (const alert of collectSmartAlerts(data)) {
      if (alert.daysLeft == null || alert.group === "incomplete") continue;
      const group = drivers.get(alert.driverId) ?? [];
      drivers.set(alert.driverId, [...group, alert]);
    }
    return [
      {
        id: `new-drivers:${newIds.sort().join("|")}`,
        question: "Have you added the new drivers and reviewed their onboarding files?",
        context: `${newIds.length} in the New Drivers list.`,
        review: () => void navigate({ to: "/drivers", search: { scope: "new", exp: "all" } }),
      },
      ...Array.from(drivers, ([driverId, alerts]): CheckInQuestion => {
        const first = alerts[0]!;
        const docs = alerts.slice(0, 3).map((alert) => `${alert.document} (${alert.expiryLabel})`);
        const extra = alerts.length - docs.length;
        return {
          id: `expiry:${alerts.map((alert) => `${alert.key}:${alert.expiryLabel}`).sort().join("|")}`,
          question: `Have you informed ${first.driver} about their document expiries?`,
          context: docs.join(" · ") + (extra > 0 ? ` · ${extra} more` : ""),
          review: () => void navigate({ to: "/drivers", search: { driver: driverId } }),
        };
      }),
      {
        id: "driver-records",
        question: "Have you double-checked driver records and uploaded the missing documents you received?",
        review: () => void navigate({ to: "/alerts" }),
      },
    ] satisfies CheckInQuestion[];
  }, [data, navigate]);

  const sources = useCallback((account: AccountData, day: string) => driverSources(account, day, data), [data]);
  const storageKey = `shaheen-compliance-check-in:${accountId}`;
  return <AccountabilityCenter repository={repository} scope="driver"
    ready={!isPreviewIsolated() && !viewOnly} sources={sources} pageTarget={pageTarget}
    openPage={() => void navigate({ to: "/accountability" })}
    unavailableReason={viewOnly
      ? "Turn off View Mode to open and update your shift responsibilities."
      : "Connect Driver Compliance Cloud to load your private shift tasks and review history."}
    reviewSource={(target) => {
      if (target === "/alerts" || target === "/drivers" || target === "/drug-tests") void navigate({ to: target });
      else {
        const [sectionId, row] = target.replace(/^\/s\//, "").split("/");
        if (sectionId) void navigate({ to: "/s/$sectionId", params: { sectionId }, search: row ? { row } : {} });
      }
    }}>
    {(accountability) => viewOnly ? null : <DashboardCheckIn storageKey={storageKey} questions={questions} accountability={accountability} />}
  </AccountabilityCenter>;
}
