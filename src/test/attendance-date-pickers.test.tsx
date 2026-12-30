import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { CompanyPaidOff } from "@/admin/components/hr/CompanyPaidOff";
import { useCompanyOffStore } from "@/admin/lib/company-off-store";
import { buildMonthlySalaryModel } from "@/admin/lib/monthly-salary-model";
import { Attendance } from "@/admin/components/hr/Attendance";
import { collectOtCandidates } from "@/admin/lib/ot-approval";
import { payrollSummary } from "@/admin/lib/reports";
import { normalizeEmployee, useApp } from "@/admin/lib/store";
import { dateIsoInTimeZone, DEFAULT_MACHINE_TZ } from "@/admin/lib/punch-tz";
import { emptyRec } from "@/admin/lib/types";
import { useWorkDate } from "@/admin/lib/workdate";

const initialApp = useApp.getState();
const initialCompanyOff = useCompanyOffStore.getState();
const initialWorkDate = useWorkDate.getState().date;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useApp.setState(initialApp, true);
  useCompanyOffStore.setState(initialCompanyOff, true);
  useWorkDate.getState().setDate(initialWorkDate);
});

test("both attendance calendars select the day shown and edited in employee cards", () => {
  const employee = normalizeEmployee({ id: "calendar-fixture", name: "Calendar Fixture" });
  const first = "2026-12-27";
  const second = "2026-12-28";
  useApp.setState({
    employees: [employee],
    records: { [first]: { [employee.id]: { ...emptyRec(), status: "half" } } },
  });
  useWorkDate.getState().setDate(first);
  render(<Attendance />);

  const top = screen.getByLabelText("Attendance date", { exact: true });
  const lower = screen.getByLabelText("Attendance date near employee cards");
  const status = within(screen.getByTestId("att-card-calendar-fixture")).getAllByRole("combobox")[0]!;
  expect(top).toHaveValue(first);
  expect(lower).toHaveValue(first);
  expect(status).toHaveValue("half");

  fireEvent.change(lower, { target: { value: second } });
  expect(top).toHaveValue(second);
  expect(status).toHaveValue("present");
  fireEvent.change(status, { target: { value: "absent" } });
  expect(useApp.getState().records[second]?.[employee.id]?.status).toBe("absent");
  expect(useApp.getState().records[first]?.[employee.id]?.status).toBe("half");

  fireEvent.change(top, { target: { value: first } });
  expect(lower).toHaveValue(first);
  expect(status).toHaveValue("half");
});

test("Attendance shows a Sunday shortfall and only disables scheduled autofill on Sundays", () => {
  const employee = normalizeEmployee({ id: "sunday-fixture", name: "Sunday Fixture" });
  const sunday = "2026-12-27";
  useApp.setState({
    employees: [employee],
    records: { [sunday]: { [employee.id]: { ...emptyRec(), status: "present", in: 1200, out: 240 } } },
  });
  useWorkDate.getState().setDate(sunday);
  render(<Attendance />);
  const fill = screen.getByRole("button", { name: "Fill Standard Times" });
  expect(fill).toBeDisabled();
  expect(screen.getByText("Sunday shortfall · 60 min")).toBeVisible();

  fireEvent.change(screen.getByLabelText("Attendance date near employee cards"), {
    target: { value: "2026-12-28" },
  });
  expect(fill).toBeEnabled();
  expect(screen.queryByText("Sunday shortfall · 60 min")).not.toBeInTheDocument();
});

test("Sunday +10 hours fills next-day punch out and protects an existing manually entered time", () => {
  const employee = normalizeEmployee({ id: "sunday-autofill", name: "Sunday Autofill" });
  const sunday = "2026-12-27";
  useApp.setState({
    employees: [employee],
    records: {},
    settings: { ...initialApp.settings, machineTimeZone: DEFAULT_MACHINE_TZ },
  });
  useWorkDate.getState().setDate(sunday);
  render(<Attendance />);
  const card = within(screen.getByTestId("att-card-sunday-autofill"));
  const fill = card.getByRole("button", { name: "Fill Punch Out +10 hours" });
  const punchIn = card.getByLabelText("Punch in");
  const punchOut = card.getByLabelText("Punch out");

  expect(fill).toBeDisabled();
  fireEvent.input(punchIn, { target: { value: "5:00 PM" } });
  expect(fill).toBeEnabled();
  fireEvent.click(fill);
  expect(punchOut).toHaveValue("3:00 AM");
  const firstOut = useApp.getState().records[sunday]?.[employee.id];
  expect(firstOut?.out).toBe(180);
  expect(dateIsoInTimeZone(new Date(firstOut!.punchOutAt!), DEFAULT_MACHINE_TZ)).toBe("2026-12-28");

  fireEvent.input(punchIn, { target: { value: "8:00 PM" } });
  expect(punchOut).toHaveValue("3:00 AM");
  const replace = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  fireEvent.click(fill);
  expect(punchOut).toHaveValue("3:00 AM");
  fireEvent.click(fill);
  expect(replace).toHaveBeenCalledTimes(2);
  expect(punchOut).toHaveValue("6:00 AM");

  fireEvent.change(screen.getByLabelText("Attendance date near employee cards"), {
    target: { value: "2026-12-28" },
  });
  expect(card.getByRole("button", { name: "Fill Punch Out +10 hours" })).toBeVisible();
});

test("Additional Day keeps the separate Overtime control and exports the entered hours", () => {
  const employee = normalizeEmployee({ id: "additional-ot-fixture", name: "Additional OT Fixture" });
  const date = "2026-12-27";
  useApp.setState({
    employees: [employee],
    records: { [date]: { [employee.id]: { ...emptyRec(), in: 480, out: 1140 } } },
    settings: { ...initialApp.settings, overpay: true },
  });
  useWorkDate.getState().setDate(date);
  render(<Attendance />);
  const card = within(screen.getByTestId("att-card-additional-ot-fixture"));

  fireEvent.click(card.getByRole("checkbox", { name: "Additional day" }));
  const overtime = card.getByRole("checkbox", { name: "Overtime" });
  fireEvent.click(overtime);
  fireEvent.change(card.getByRole("spinbutton", { name: "Overtime hours" }), {
    target: { value: "1.25" },
  });

  const app = useApp.getState();
  expect(app.records[date]?.[employee.id]).toMatchObject({
    extraMarked: true,
    otMarked: true,
    otMode: "custom",
    otHours: 1.25,
  });
  expect(payrollSummary(app, date, date)[0]).toMatchObject({
    regularShiftHours: 0,
    additionalDayHours: 11,
    overtimeHours: 1.25,
  });
  expect(collectOtCandidates({ ...app, month: "2026-12" })).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ date, kind: "additional_day", minutes: 660 }),
      expect.objectContaining({ date, kind: "overtime", minutes: 75 }),
    ]),
  );

  fireEvent.click(overtime);
  expect(payrollSummary(useApp.getState(), date, date)[0]).toMatchObject({
    additionalDayHours: 11,
    overtimeHours: 0,
  });
});

test("a weekday fills both punches from a scheduled start when Punch In is blank", () => {
  const date = "2026-12-28";
  const dept = { id: "late-start", name: "Late Start", start: 1020, end: 180 };
  const employee = normalizeEmployee({ id: "scheduled-fixture", deptId: dept.id, name: "Scheduled Fixture" });
  useApp.setState({ employees: [employee], depts: [dept], records: {} });
  useWorkDate.getState().setDate(date);
  render(<Attendance />);
  fireEvent.click(screen.getByRole("button", { name: "Fill Punch Out +10 hours" }));
  const rec = useApp.getState().records[date]?.[employee.id];
  expect(rec).toMatchObject({ in: 1020, out: 180 });
  expect(dateIsoInTimeZone(new Date(rec!.punchOutAt!), DEFAULT_MACHINE_TZ)).toBe("2026-12-29");
});

test("a second leave shows the first leave and saves the selected credit month", () => {
  const date = "2026-12-28";
  const employee = normalizeEmployee({ id: "leave-fixture", name: "Leave Fixture", joinMonth: "2026-11" });
  useApp.setState({ employees: [employee], records: {
    "2026-12-27": { [employee.id]: { ...emptyRec(), status: "leave", leavePaidFromMonth: "2026-12" } },
  } });
  useWorkDate.getState().setDate(date);
  render(<Attendance />);
  const card = within(screen.getByTestId("att-card-leave-fixture"));
  fireEvent.change(card.getAllByRole("combobox")[0]!, { target: { value: "leave" } });
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText(/Dec 27, 2026 · Paid/)).toBeVisible();
  fireEvent.change(dialog.getByLabelText("Leave type"), { target: { value: "paid" } });
  const credit = dialog.getByLabelText("Paid leave credit month");
  expect(within(credit).queryByRole("option", { name: "2026-12" })).not.toBeInTheDocument();
  fireEvent.change(credit, { target: { value: "2026-11" } });
  fireEvent.click(dialog.getByRole("button", { name: "Save leave" }));
  expect(useApp.getState().records[date]?.[employee.id]).toMatchObject({
    status: "leave",
    leavePaid: true,
    leavePaidFromMonth: "2026-11",
  });
});

test("Office Boy present-only attendance records a working day without punch fields", () => {
  const date = "2026-12-28";
  const department = { id: "office-boy", name: "Office Boy", start: 480, end: 1080 };
  const employee = normalizeEmployee({
    id: "office-boy-fixture", name: "Office Fixture", deptId: department.id,
    presentOnlyAttendance: true, joinMonth: "2026-12",
  });
  useApp.setState({ employees: [employee], depts: [department], records: {} });
  useWorkDate.getState().setDate(date);
  render(<Attendance />);
  const card = within(screen.getByTestId("att-card-office-boy-fixture"));
  expect(card.queryByLabelText("Punch in")).not.toBeInTheDocument();
  fireEvent.click(card.getByRole("button", { name: "Mark present" }));
  expect(useApp.getState().records[date]?.[employee.id]).toMatchObject({
    presentOnly: true, status: "present", in: null, out: null,
  });
  expect(card.getByText(/counts as one working day/)).toBeVisible();
});


test("department holidays appear in Attendance and a holiday call-in counts only as Additional Day", () => {
  const dates = ["2026-12-29", "2026-12-30"] as const;
  const depts = [
    { id: "dispatch", name: "Dispatch", start: 480, end: 1080 },
    { id: "accounts", name: "Accounts", start: 480, end: 1080 },
  ];
  const dispatched = normalizeEmployee({ id: "dispatch-fixture", name: "Dispatch Staff", deptId: "dispatch" });
  const accountant = normalizeEmployee({ id: "accounts-fixture", name: "Accounts Staff", deptId: "accounts" });
  const employees = [dispatched, accountant];
  const settings = { ...initialApp.settings, machineTimeZone: DEFAULT_MACHINE_TZ, overpay: true };
  useApp.setState({ employees, depts, settings, records: {}, perf: {} });
  useCompanyOffStore.setState({ events: [], credits: [], extraPays: [], outcomes: [] });
  const view = render(<CompanyPaidOff />);

  let holidayDate = screen.getByTestId("company-off-date");
  fireEvent.change(holidayDate, { target: { value: dates[0] } });
  fireEvent.click(screen.getByRole("button", { name: "Save event" }));
  expect(useApp.getState().records[dates[0]]?.[accountant.id]?.status).toBe("company_off");

  holidayDate = screen.getByTestId("company-off-date");
  fireEvent.change(holidayDate, { target: { value: dates[1] } });
  fireEvent.click(screen.getByLabelText("Selected departments / shifts"));
  fireEvent.click(screen.getByLabelText("Dispatch", { exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "Save event" }));
  expect(useApp.getState().records[dates[1]]?.[dispatched.id]?.status).toBe("company_off");
  expect(useApp.getState().records[dates[1]]?.[accountant.id]).toBeUndefined();

  view.unmount();
  useWorkDate.getState().setDate(dates[1]);
  render(<Attendance />);
  const card = within(screen.getByTestId("att-card-dispatch-fixture"));
  expect(card.getByText("Company Holiday · Company Paid Off")).toBeVisible();
  fireEvent.click(card.getByRole("button", { name: "Called in · Additional Day" }));
  const candidates = () => collectOtCandidates({ employees, depts, settings, records: useApp.getState().records, month: "2026-12" });
  expect(candidates()).toEqual([]);
  fireEvent.input(card.getByLabelText("Punch in"), { target: { value: "6:00 PM" } });
  fireEvent.input(card.getByLabelText("Punch out"), { target: { value: "3:00 AM" } });
  expect(candidates()).toEqual([expect.objectContaining({ employeeId: dispatched.id, kind: "additional_day", minutes: 540 })]);
  expect(useCompanyOffStore.getState().credits).toEqual([]);

  const salary = buildMonthlySalaryModel({ employees, depts, settings, perf: {}, records: useApp.getState().records }, "2026-12");
  expect(salary.rows.find((row) => row.employeeId === dispatched.id)).toMatchObject({
    paidLeaveDays: 2, workedDays: 0, extraDays: 1, otHours: 0,
  });
});
