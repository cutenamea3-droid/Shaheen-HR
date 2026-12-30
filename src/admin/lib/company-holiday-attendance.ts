import { applyCompanyPaidOffStatus, applyHolidayWorkedStatus } from "./company-off-eval";
import type { CompanyOffEvent } from "./company-off-store";
import { resolveDeptIdAsOf } from "./shift-assignment";
import type { DayRec, Employee } from "./types";

export function companyOffApplies(event: CompanyOffEvent, employee: Employee) {
  return (!event.eligibleEmployeeIds?.length || event.eligibleEmployeeIds.includes(employee.id)) &&
    (!event.departmentIds?.length || event.departmentIds.includes(resolveDeptIdAsOf(employee, event.date)));
}

export function companyHolidayAttendance(event: CompanyOffEvent): DayRec {
  return { ...applyCompanyPaidOffStatus(undefined), companyHolidayId: event.id, extraMarked: false, extraHours: null };
}

export function isGeneratedCompanyHoliday(rec: DayRec, eventId: string) {
  return rec.companyHolidayId === eventId && rec.status === "company_off" &&
    rec.note === "Company Paid Off" && [rec.in, rec.out, rec.bin, rec.bout].every((punch) => punch == null);
}

export function markCompanyHolidayWorked(rec: DayRec | undefined, eventId: string): DayRec {
  const restored = rec?.status === "company_off"
    ? { ...rec, resolvedWarnings: [] }
    : rec;
  return {
    ...applyHolidayWorkedStatus(restored),
    status: "present",
    companyHolidayId: eventId,
    holidayAdditionalDay: true,
    extraMarked: true,
    extraHours: null,
    presentOnly: false,
    doubleShift: false,
    otMarked: false,
    otHours: 0,
  };
}
