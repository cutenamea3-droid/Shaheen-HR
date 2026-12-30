import { AccountabilityCenter } from "@/components/accountability/AccountabilityCenter";
import { createAccountRepository } from "@/lib/accountability/repository";
import { activeDriverTaskScope, activeDriverWork, driverSources } from "@/lib/accountability/driver-sources";
import type { AccountData, WorkItem } from "@/lib/accountability/model";
import { supabase } from "@/integrations/supabase/client";
import { isPreviewIsolated } from "@/lib/preview-isolated";
import { useCallback, useMemo } from "react";
import { useNavigate } from "@tanstack/react-router";
import { DashboardCheckIn, type CheckInQuestion } from "@/components/DashboardCheckIn";
import { collectSmartAlerts, type SmartAlert } from "@/lib/alerts";
import type { AppData } from "@/lib/sections";
import { useSyncStatus } from "@/lib/store";

const repository = createAccountRepository(supabase, "driver");

export function ComplianceCheckIn({ accountId, data, pageTarget, viewOnly }: {
  accountId: string; data: AppData; pageTarget: HTMLElement | null; viewOnly: boolean;
}) {
  const navigate = useNavigate();
  const sync = useSyncStatus();
  const active = useMemo(() => activeDriverTaskScope(data), [data]);
  const includeTask = useCallback((task: WorkItem) => activeDriverWork(active, task), [active]);
  const questions = useMemo(() => {
    const drivers = new Map<string, SmartAlert[]>();
    for (const alert of collectSmartAlerts(data)) {
      if (!active.drivers.has(alert.driverId) || alert.daysLeft == null || alert.group === "incomplete") continue;
      const group = drivers.get(alert.driverId) ?? [];
      drivers.set(alert.driverId, [...group, alert]);
    }
    return [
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
        question: "Have you double-checked active company driver records and uploaded the missing documents you received?",
        review: () => void navigate({ to: "/alerts" }),
      },
    ] satisfies CheckInQuestion[];
  }, [active, data, navigate]);

  const sources = useCallback((account: AccountData, day: string) => driverSources(account, day, data, active), [data, active]);
  const storageKey = `shaheen-compliance-check-in:${accountId}`;
  return <AccountabilityCenter repository={repository} scope="driver"
    ready={!isPreviewIsolated() && !viewOnly} sourceReady={sync === "synced"}
    includeTask={includeTask} sources={sources} pageTarget={pageTarget}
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
