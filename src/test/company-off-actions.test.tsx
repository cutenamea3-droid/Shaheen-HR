import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { CompanyPaidOff } from "@/admin/components/hr/CompanyPaidOff";
import { useCompanyOffStore } from "@/admin/lib/company-off-store";
import { useEmployeeFinanceLive } from "@/admin/lib/employee-finance-live";
import { usePayrollPolicyStore } from "@/admin/lib/payroll-policy";
import { normalizeEmployee, useApp } from "@/admin/lib/store";
import { emptyRec } from "@/admin/lib/types";

const snapshots = {
  attendance: useApp.getState(),
  company: useCompanyOffStore.getState(),
  finance: useEmployeeFinanceLive.getState(),
  policy: usePayrollPolicyStore.getState(),
};

afterEach(() => {
  cleanup();
  useApp.setState(snapshots.attendance, true);
  useCompanyOffStore.setState(snapshots.company, true);
  useEmployeeFinanceLive.setState(snapshots.finance, true);
  usePayrollPolicyStore.setState(snapshots.policy, true);
  vi.restoreAllMocks();
});

function fixture() {
  const employee = normalizeEmployee({ id: "holiday-fixture", name: "Holiday Fixture", deptId: "dispatch" });
  const date = "2026-12-25";
  useApp.setState({
    employees: [employee],
    depts: [{ id: "dispatch", name: "Dispatch", start: 480, end: 1080 }],
    records: { [date]: { [employee.id]: { ...emptyRec(), in: 540, out: 1020, noBreak: true } } },
  });
  const store = useCompanyOffStore.getState();
  store.resetAll();
  const original = store.upsertEvent({ date, title: "Earlier holiday" });
  if (!original.ok) throw Error(original.error);
  return { employee, date, event: original.event };
}

test("holiday approval changes the row and using a credit reports success beside the action", () => {
  const { employee } = fixture();
  render(<CompanyPaidOff />);
  fireEvent.click(screen.getByRole("button", { name: /Earlier holiday/ }));
  fireEvent.click(screen.getByTestId(`company-off-approve-${employee.id}`));
  expect(screen.getByText("Credit available")).toBeVisible();
  const { credits } = useCompanyOffStore.getState();
  const id = credits[0]!.id;
  const section = within(screen.getByTestId("company-off-credits"));
  fireEvent.click(section.getByTestId(`company-off-use-${id}`));
  expect(section.getByText("Choose a Comp Off date first.")).toBeVisible();
  fireEvent.change(section.getByTestId(`company-off-use-date-${id}`), { target: { value: "2026-12-30" } });
  fireEvent.click(section.getByTestId(`company-off-use-${id}`));
  expect(section.getByText("Used as Comp Off on 2026-12-30")).toBeVisible();
  expect(section.getByText(/The credit is now used/)).toBeVisible();
  expect(useApp.getState().records["2026-12-30"]?.[employee.id]?.status).toBe("comp_off");
  expect(section.queryByTestId(`company-off-convert-${id}`)).toBeNull();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Undo approval" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Comp Off already used");
  expect(useCompanyOffStore.getState().outcomes[0]?.approved).toBe(true);
  expect(useApp.getState().records["2026-12-30"]?.[employee.id]?.status).toBe("comp_off");
});

test("undo restores the attendance and removes the unused credit for that employee", () => {
  const { employee, date } = fixture();
  useApp.getState().setRec(date, employee.id, { note: "Original shift note" });
  const previous = useApp.getState().records[date]?.[employee.id];
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<CompanyPaidOff />);
  fireEvent.click(screen.getByRole("button", { name: /Earlier holiday/ }));
  fireEvent.click(screen.getByTestId(`company-off-approve-${employee.id}`));
  expect(useApp.getState().records[date]?.[employee.id]?.holidayWorked).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "Undo approval" }));
  expect(useApp.getState().records[date]?.[employee.id]).toEqual(previous);
  expect(useCompanyOffStore.getState().credits).toEqual([]);
  expect(screen.getByText("Approval undone. Previous attendance restored.")).toBeVisible();
  fireEvent.click(screen.getByTestId(`company-off-approve-${employee.id}`));
  expect(useCompanyOffStore.getState().credits).toHaveLength(1);
});

test("undo of an older approval leaves the original attendance for review", () => {
  const { employee, event, date } = fixture();
  const previous = useApp.getState().records[date]?.[employee.id];
  useCompanyOffStore.getState().saveOutcome({
    eventId: event.id, employeeId: employee.id, holidayDate: date, scenario: "D",
    label: "Worked", approved: true,
  });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<CompanyPaidOff />);
  fireEvent.click(screen.getByRole("button", { name: /Earlier holiday/ }));
  fireEvent.click(screen.getByRole("button", { name: "Undo approval" }));
  expect(useCompanyOffStore.getState().outcomes[0]?.approved).toBe(false);
  expect(useApp.getState().records[date]?.[employee.id]).toEqual(previous);
  expect(screen.getByText(/Review this employee's attendance/)).toBeVisible();
});

test("conversion uses the credit's own holiday month and shows the amount before applying", () => {
  const { employee, event } = fixture();
  const store = useCompanyOffStore.getState();
  const granted = store.grantCompCredit({ employeeId: employee.id, sourceEventId: event.id, sourceDate: event.date });
  if (!granted.ok) throw Error(granted.error);
  store.upsertEvent({ date: "2026-11-22", title: "Other event" });
  const finance = useEmployeeFinanceLive.getState();
  finance.upsertPaymentDue(employee.id, "2026-12", 60000);
  finance.upsertPaymentDue(employee.id, "2026-11", 30000);
  usePayrollPolicyStore.setState({ policy: { ...snapshots.policy.policy, workingDaysDivisor: 25, divisorPolicyConfirmed: true } });
  render(<CompanyPaidOff />);
  fireEvent.click(screen.getByRole("button", { name: /Other event/ }));
  const button = screen.getByTestId(`company-off-convert-${granted.credit.id}`);
  expect(button).toHaveTextContent("2,400");
  fireEvent.click(button);
  expect(useCompanyOffStore.getState().extraPays[0]).toMatchObject({ amountPkr: 2400, holidayDate: event.date });
  expect(screen.getByText(/Approved in the Holiday pay ledger below/)).toBeVisible();
});
