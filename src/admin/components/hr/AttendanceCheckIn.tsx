import { DashboardCheckIn, useCheckInDate, type CheckInQuestion } from "@/components/DashboardCheckIn";
import { previousIsoDay } from "@/admin/lib/admin-date-nav";
import { useAdminNav } from "@/admin/lib/admin-nav";
import { useCompanyOffStore } from "@/admin/lib/company-off-store";
import { shouldCreateAttendanceMission } from "@/admin/lib/hr-reminders";
import { hrDayRecHasAttendance } from "@/admin/lib/hr-sync-protect";
import { useApp } from "@/admin/lib/store";
import { useWorkDate } from "@/admin/lib/workdate";

export function AttendanceCheckIn({ accountEmail }: { accountEmail: string }) {
  const { setDate } = useWorkDate();
  const requestAttendance = useAdminNav((state) => state.requestAttendance);
  const requestTab = useAdminNav((state) => state.requestTab);
  const today = useCheckInDate();
  const previous = previousIsoDay(today);
  const attendance = useApp((state) => state.records[previous]);
  const companyOff = useCompanyOffStore((state) => state.events);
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

  return <DashboardCheckIn storageKey={`shaheen-attendance-check-in:${accountEmail}`} questions={questions} />;
}
