import { useCallback, useSyncExternalStore } from "react";
import { AccountabilityCenter } from "@/components/accountability/AccountabilityCenter";
import { createAccountRepository } from "@/lib/accountability/repository";
import type { AccountData } from "@/lib/accountability/model";
import { attendanceSources } from "@/admin/lib/accountability-sources";
import { getSyncStatus, subscribeSync } from "@/admin/lib/cloud-sync";
import { supabase } from "@/admin/integrations/supabase/client";
import { isPreviewIsolated } from "@/lib/preview-isolated";
import { DashboardCheckIn, useCheckInDate, type CheckInQuestion } from "@/components/DashboardCheckIn";
import { previousIsoDay } from "@/admin/lib/admin-date-nav";
import { useAdminNav } from "@/admin/lib/admin-nav";
import { useCompanyOffStore } from "@/admin/lib/company-off-store";
import { shouldCreateAttendanceMission } from "@/admin/lib/hr-reminders";
import { hrDayRecHasAttendance } from "@/admin/lib/hr-sync-protect";
import { useApp } from "@/admin/lib/store";
import { useWorkDate } from "@/admin/lib/workdate";

const repository = createAccountRepository(supabase, "hr");

export function AttendanceCheckIn({ accountEmail, localOnly, pageTarget }: {
  accountEmail: string; localOnly: boolean; pageTarget: HTMLElement | null;
}) {
  const { setDate } = useWorkDate();
  const requestAttendance = useAdminNav((state) => state.requestAttendance);
  const requestTab = useAdminNav((state) => state.requestTab);
  const today = useCheckInDate();
  const previous = previousIsoDay(today);
  const attendance = useApp((state) => state.records[previous]);
  const companyOff = useCompanyOffStore((state) => state.events);
  const employees = useApp((state) => state.employees);
  const depts = useApp((state) => state.depts);
  const records = useApp((state) => state.records);
  const settings = useApp((state) => state.settings);
  const sync = useSyncExternalStore(subscribeSync, getSyncStatus, () => "connecting");
  const sources = useCallback((account: AccountData, day: string) =>
    attendanceSources(account, day, employees, depts, records, settings, companyOff),
    [companyOff, depts, employees, records, settings]);
  const questions: CheckInQuestion[] = [];

  if (shouldCreateAttendanceMission(today, companyOff.map((event) => event.date))) {
    const count = Object.values(attendance ?? {}).filter(hrDayRecHasAttendance).length;
    questions.push(
      {
        id: `attendance:${previous}`,
        question: `Have you entered and reviewed attendance for ${previous}?`,
        context: `${count} employee attendance entries recorded for that date.`,
        review: () => {
          setDate(previous);
          requestAttendance("missing", { expandIncomplete: true });
        },
      },
      {
        id: `missed-punches:${previous}`,
        question: "Have you followed up on missed punches and checked corrections?",
        review: () => {
          setDate(previous);
          requestAttendance("review");
        },
      },
    );
  }
  questions.push(
    {
      id: "leave-review",
      question: "Have you reviewed leave requests and confirmed any absences?",
      review: () => requestTab("leave"),
    },
    {
      id: "overtime-review",
      question: "Have you checked overtime and additional days before approving them?",
      review: () => requestTab("overtime"),
    },
  );

  const storageKey = `shaheen-attendance-check-in:${accountEmail}`;
  const connected = !localOnly && !isPreviewIsolated();
  return <AccountabilityCenter repository={repository} scope="hr" ready={connected} sourceReady={sync === "synced"}
    pageTarget={pageTarget} openPage={() => requestTab("accountability")}
    unavailableReason="Connect HR Cloud to load your private shift tasks and review history."
    sources={sources} reviewSource={(target, day) => {
      setDate(day);
      if (target === "missing-attendance") requestAttendance("missing", { expandIncomplete: true });
      else requestTab(target);
    }}>
    {(accountability) => <DashboardCheckIn storageKey={storageKey} questions={questions} accountability={accountability} />}
  </AccountabilityCenter>;
}
